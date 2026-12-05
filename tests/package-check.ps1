$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('dzhz-plugin-package-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $testRoot
$builder = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../Build-Plugin.ps1'))

function Assert-Check([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}

function Read-Entry($Archive, [string]$Name) {
    $entry = $Archive.GetEntry($Name)
    Assert-Check ($null -ne $entry) "Missing archive entry: $Name"
    $stream = $entry.Open()
    $buffer = [System.IO.MemoryStream]::new()
    try {
        $stream.CopyTo($buffer)
        return ,$buffer.ToArray()
    } finally { $stream.Dispose(); $buffer.Dispose() }
}

Push-Location $testRoot
try {
    # A disposable key exercises the package format without using a release identity.
    & $builder -GenerateKey -KeyFile 'test-key.pk8' -OutputZip 'test-plugin.zip'
    $keyHash = (Get-FileHash -LiteralPath 'test-key.pk8').Hash
    $archive = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $testRoot 'test-plugin.zip'))
    $verifier = [System.Security.Cryptography.ECDsa]::Create()
    try {
        $manifestBytes = Read-Entry $archive 'dzhz.plugin.json'
        $manifest = [Text.Encoding]::UTF8.GetString($manifestBytes) | ConvertFrom-Json
        $signature = [Convert]::FromBase64String([Text.Encoding]::UTF8.GetString((Read-Entry $archive 'dzhz.plugin.sig')))
        Assert-Check ($manifest.id -eq 'top.dzhz.plugin.sports_run_ui' -and $manifest.type -eq 'web-ui') 'Unexpected plugin identity'
        Assert-Check ($manifest.files.Count -eq 3 -and $archive.Entries.Count -eq 5) 'Unexpected package contents'
        $consumed = 0
        $verifier.ImportSubjectPublicKeyInfo([Convert]::FromBase64String($manifest.pubkey), [ref]$consumed)
        $hashAlgorithm = [System.Security.Cryptography.HashAlgorithmName]::SHA256
        $signatureFormat = [System.Security.Cryptography.DSASignatureFormat]::Rfc3279DerSequence
        Assert-Check ($verifier.VerifyData($manifestBytes, $signature, $hashAlgorithm, $signatureFormat)) 'Manifest signature is invalid'
        foreach ($file in $manifest.files) {
            $bytes = Read-Entry $archive $file.path
            $hash = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
            Assert-Check ($bytes.Length -eq $file.size -and $hash -eq $file.sha256) "Payload checksum mismatch: $($file.path)"
        }
        $sourceHash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot '../sports-run-ui.js')).Hash.ToLowerInvariant()
        Assert-Check (($manifest.files | Where-Object path -eq 'sports-run-ui.js').sha256 -eq $sourceHash) 'Packaged script differs from source'
        $manifestBytes[0] = $manifestBytes[0] -bxor 1
        Assert-Check (!$verifier.VerifyData($manifestBytes, $signature, $hashAlgorithm, $signatureFormat)) 'A modified manifest passed signature verification'
        $scriptBytes = Read-Entry $archive 'sports-run-ui.js'
        $scriptBytes[0] = $scriptBytes[0] -bxor 1
        $modifiedHash = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($scriptBytes)).ToLowerInvariant()
        Assert-Check ($modifiedHash -ne $sourceHash) 'A modified payload passed its checksum'
        $publicKey = $manifest.pubkey
    } finally { $archive.Dispose(); $verifier.Dispose() }
    & $builder -KeyFile 'test-key.pk8' -OutputZip 'test-plugin.zip'
    Assert-Check ((Get-FileHash -LiteralPath 'test-key.pk8').Hash -eq $keyHash) 'Rebuild changed the signing key'
    $rebuilt = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $testRoot 'test-plugin.zip'))
    try {
        $updated = [Text.Encoding]::UTF8.GetString((Read-Entry $rebuilt 'dzhz.plugin.json')) | ConvertFrom-Json
        Assert-Check ($updated.pubkey -eq $publicKey) 'Rebuild changed the plugin identity'
    } finally { $rebuilt.Dispose() }
    Assert-Check (@(Get-ChildItem -LiteralPath $testRoot -Force -Filter '*.tmp').Count -eq 0) 'Successful builds left temporary ZIPs behind'
    if ($IsLinux) {
        $packageHash = (Get-FileHash -LiteralPath 'test-plugin.zip').Hash
        $PSNativeCommandUseErrorActionPreference = $false
        $previousExitCode = $global:LASTEXITCODE
        # Force a real write failure after ZIP creation, without touching release keys.
        & prlimit --core=0:0 --fsize=1024:1024 -- (Join-Path $PSHOME 'pwsh') -NoProfile -File $builder -KeyFile (Join-Path $testRoot 'test-key.pk8') -OutputZip (Join-Path $testRoot 'test-plugin.zip') *> $null
        $limitedExitCode = $LASTEXITCODE
        $global:LASTEXITCODE = $previousExitCode
        Assert-Check ($limitedExitCode -ne 0) 'The bounded file size did not interrupt the build'
        Assert-Check ((Get-FileHash -LiteralPath 'test-plugin.zip').Hash -eq $packageHash) 'An interrupted build damaged the previous ZIP'
        Assert-Check ((Get-FileHash -LiteralPath 'test-key.pk8').Hash -eq $keyHash) 'An interrupted build changed the signing key'
    }
    $collisionRefused = $false
    try { & $builder -KeyFile 'test-key.pk8' -OutputZip 'test-key.pk8' }
    catch { $collisionRefused = $_.Exception.Message -eq 'The output ZIP must not overwrite the signing key.' }
    Assert-Check $collisionRefused 'Output must not overwrite the signing key'
    if ($IsLinux) {
        $null = New-Item -ItemType Directory -Path 'real-signing'
        Copy-Item -LiteralPath 'test-key.pk8' -Destination 'real-signing/key.pk8'
        $null = New-Item -ItemType SymbolicLink -Path 'signing-alias' -Target (Join-Path $testRoot 'real-signing')
        $null = New-Item -ItemType SymbolicLink -Path 'nested-alias' -Target 'signing-alias'
        $null = New-Item -ItemType SymbolicLink -Path 'key-alias.pk8' -Target 'real-signing/key.pk8'
        foreach ($paths in @(
            @('real-signing/key.pk8', 'signing-alias/key.pk8'),
            @('signing-alias/key.pk8', 'real-signing/key.pk8'),
            @('real-signing/key.pk8', 'nested-alias/key.pk8'),
            @('real-signing/key.pk8', 'key-alias.pk8')
        )) {
            $aliasRefused = $false
            try { & $builder -KeyFile $paths[0] -OutputZip $paths[1] }
            catch { $aliasRefused = $_.Exception.Message -eq 'The output ZIP must not overwrite the signing key.' }
            Assert-Check $aliasRefused "A signing key alias was not refused: $($paths[1])"
            Assert-Check ((Get-FileHash -LiteralPath 'real-signing/key.pk8').Hash -eq $keyHash) 'A path alias damaged the disposable signing key'
        }
        & $builder -KeyFile 'signing-alias/key.pk8' -OutputZip 'nested-alias/new-output/plugin.zip'
        Assert-Check (Test-Path -LiteralPath 'real-signing/new-output/plugin.zip') 'Safe paths through directory links must still build'
        Assert-Check ((Get-FileHash -LiteralPath 'real-signing/key.pk8').Hash -eq $keyHash) 'A safe alias build changed the key'
    }
    $refused = $false
    try { & $builder -GenerateKey -KeyFile 'test-key.pk8' -OutputZip 'test-plugin.zip' }
    catch { $refused = $_.Exception.Message -eq 'Key already exists; reuse it for updates.' }
    Assert-Check $refused 'Generating a replacement key must fail'
    Write-Output 'PASS: package payloads, signature, tampering rejection, atomic promotion, interrupted build protection, path aliases and signing key reuse.'
} finally {
    Pop-Location
    $resolvedTestRoot = [System.IO.Path]::GetFullPath($testRoot)
    $resolvedTempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
    if (!$resolvedTestRoot.StartsWith($resolvedTempRoot) -or (Split-Path -Leaf $resolvedTestRoot) -notmatch '^dzhz-plugin-package-[a-f0-9]{32}$') {
        throw "Refusing to remove unexpected temporary directory: $resolvedTestRoot"
    }
    Remove-Item -LiteralPath $resolvedTestRoot -Recurse -Force
}
