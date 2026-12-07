param(
    [string]$KeyFile = (Join-Path $PSScriptRoot 'signing/private-key.pk8'),
    [string]$OutputZip = (Join-Path $PSScriptRoot 'build/sports-run-ui.zip'),
    [switch]$GenerateKey
)
$ErrorActionPreference = 'Stop'
function Resolve-PhysicalPath([string]$Path, [int]$LinkDepth = 0) {
    if ($LinkDepth -ge 40) { throw 'Too many symbolic links in package path.' }
    $fullPath = [System.IO.Path]::GetFullPath($Path, (Get-Location).Path)
    $rootPath = [System.IO.Path]::GetPathRoot($fullPath)
    $resolved = $rootPath
    foreach ($part in $fullPath.Substring($rootPath.Length).Split([System.IO.Path]::DirectorySeparatorChar, [StringSplitOptions]::RemoveEmptyEntries)) {
        $resolved = Join-Path $resolved $part
        $info = if ([System.IO.Directory]::Exists($resolved)) {
            [System.IO.DirectoryInfo]::new($resolved)
        } else { [System.IO.FileInfo]::new($resolved) }
        if ($info.LinkTarget) {
            $target = $info.ResolveLinkTarget($false)
            if (!$target) { throw "Cannot resolve package path: $resolved" }
            $resolved = Resolve-PhysicalPath $target.FullName ($LinkDepth + 1)
        }
    }
    return $resolved
}
$KeyFile = Resolve-PhysicalPath $KeyFile
$OutputZip = Resolve-PhysicalPath $OutputZip
if ($KeyFile -eq $OutputZip) { throw 'The output ZIP must not overwrite the signing key.' }
$temporaryZip = $null
function Read-PackageBytes($Archive, [string]$Name) {
    $entry = $Archive.GetEntry($Name)
    if (!$entry) { throw "Missing package entry: $Name" }
    $stream = $entry.Open()
    $buffer = [System.IO.MemoryStream]::new()
    try { $stream.CopyTo($buffer); return ,$buffer.ToArray() }
    finally { $stream.Dispose(); $buffer.Dispose() }
}
$key = [System.Security.Cryptography.ECDsa]::Create([System.Security.Cryptography.ECCurve+NamedCurves]::nistP256)
try {
    if ($GenerateKey) {
        if (Test-Path -LiteralPath $KeyFile) { throw 'Key already exists; reuse it for updates.' }
        $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $KeyFile)
        [System.IO.File]::WriteAllBytes($KeyFile, $key.ExportPkcs8PrivateKey())
    } else {
        if (!(Test-Path -LiteralPath $KeyFile)) { throw 'Key missing. Use -GenerateKey for the first build only.' }
        $consumed = 0
        $key.ImportPkcs8PrivateKey([System.IO.File]::ReadAllBytes($KeyFile), [ref]$consumed)
    }
    $scriptPath = Join-Path $PSScriptRoot 'sports-run-ui.js'
    $scriptBytes = [System.IO.File]::ReadAllBytes($scriptPath)
    $licensePath = Join-Path $PSScriptRoot 'LICENSE'
    if (!(Test-Path -LiteralPath $licensePath)) {
        $licensePath = Join-Path $PSScriptRoot '../../LICENSE'
    }
    $payloads = [ordered]@{
        'sports-run-ui.js' = $scriptBytes
        'NOTICE.md' = [System.IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'NOTICE.md'))
        'LICENSE' = [System.IO.File]::ReadAllBytes($licensePath)
    }
    $manifest = [ordered]@{
        manifestVersion = 1
        id = 'top.dzhz.plugin.sports_run_ui'
        name = '乐跑界面优化'
        summary = '可选的学校实时乐跑快速进入、界面、提示和地图交互优化'
        version = '1.1.16'
        versionCode = 18
        minAppVersionCode = 103
        author = @{ name = '校园体育贡献者' }
        type = 'web-ui'
        webUi = @{ target = 'sports-run'; script = 'sports-run-ui.js' }
        files = @(foreach ($path in $payloads.Keys) {
            @{
                path = $path
                sha256 = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($payloads[$path])).ToLowerInvariant()
                size = $payloads[$path].Length
            }
        })
        pubkey = [Convert]::ToBase64String($key.ExportSubjectPublicKeyInfo())
    }
    $manifestBytes = [Text.Encoding]::UTF8.GetBytes(($manifest | ConvertTo-Json -Depth 8))
    $signature = $key.SignData(
        $manifestBytes,
        [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.DSASignatureFormat]::Rfc3279DerSequence
    )
    $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $OutputZip)
    $temporaryZip = Join-Path (Split-Path -Parent $OutputZip) ('.' + [System.IO.Path]::GetFileName($OutputZip) + '.' + [Guid]::NewGuid().ToString('N') + '.tmp')
    $zip = [System.IO.Compression.ZipArchive]::new(
        [System.IO.File]::Open($temporaryZip, [System.IO.FileMode]::CreateNew),
        [System.IO.Compression.ZipArchiveMode]::Create
    )
    try {
        $entries = [ordered]@{
            'dzhz.plugin.json' = $manifestBytes
            'dzhz.plugin.sig' = [Text.Encoding]::UTF8.GetBytes([Convert]::ToBase64String($signature))
        }
        foreach ($path in $payloads.Keys) { $entries[$path] = $payloads[$path] }
        foreach ($name in $entries.Keys) {
            $stream = $zip.CreateEntry($name).Open()
            try { $stream.Write($entries[$name], 0, $entries[$name].Length) }
            finally { $stream.Dispose() }
        }
    } finally { $zip.Dispose() }
    $check = [System.IO.Compression.ZipFile]::OpenRead($temporaryZip)
    try {
        if ($check.Entries.Count -ne $entries.Count) { throw 'Unexpected package entries.' }
        foreach ($name in $entries.Keys) {
            $actual = Read-PackageBytes $check $name
            $expectedHash = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($entries[$name]))
            $actualHash = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($actual))
            if ($actual.Length -ne $entries[$name].Length -or $actualHash -ne $expectedHash) {
                throw "Package verification failed: $name"
            }
        }
        $signedManifest = Read-PackageBytes $check 'dzhz.plugin.json'
        $signedValue = [Convert]::FromBase64String([Text.Encoding]::UTF8.GetString((Read-PackageBytes $check 'dzhz.plugin.sig')))
        if (!$key.VerifyData($signedManifest, $signedValue, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.DSASignatureFormat]::Rfc3279DerSequence)) {
            throw 'Package signature verification failed.'
        }
    } finally { $check.Dispose() }
    $currentKeyPath = Resolve-PhysicalPath $KeyFile
    $currentOutputPath = Resolve-PhysicalPath $OutputZip
    if ($currentKeyPath -eq $currentOutputPath) { throw 'The output ZIP must not overwrite the signing key.' }
    if ($currentKeyPath -ne $KeyFile -or $currentOutputPath -ne $OutputZip) { throw 'Package paths changed during the build.' }
    # Promote only a complete, verified ZIP from the same filesystem.
    [System.IO.File]::Move($temporaryZip, $OutputZip, $true)
    $temporaryZip = $null
    Write-Output "Built: $OutputZip"
    Write-Output "SHA256: $((Get-FileHash -LiteralPath $OutputZip -Algorithm SHA256).Hash.ToLowerInvariant())"
} finally {
    $key.Dispose()
    if ($temporaryZip -and [System.IO.File]::Exists($temporaryZip)) { [System.IO.File]::Delete($temporaryZip) }
}
