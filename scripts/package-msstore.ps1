[CmdletBinding()]
param(
    [string]$Source = "$PSScriptRoot/../apps/shell/release/win-unpacked",
    [string]$Output = "$PSScriptRoot/../apps/shell/release",
    [string]$Version = (Get-Content "$PSScriptRoot/../apps/shell/package.json" -Raw | ConvertFrom-Json).version
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}$') { throw "Invalid stable version: $Version" }
$msixVersion = [version]"$Version.0"
if ($msixVersion.Major -gt 65535 -or $msixVersion.Minor -gt 65535 -or $msixVersion.Build -gt 65535) {
    throw "MSIX version out of range: $Version"
}
$root = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$assets = (Resolve-Path "$PSScriptRoot/../apps/shell/build/msstore").Path
$fileVersion = (Get-Item -LiteralPath "$root/IeumOffice.exe").VersionInfo.FileVersion
if ($fileVersion -notin $Version, "$Version.0") { throw "IeumOffice.exe version $fileVersion does not match $Version" }
$tool = Get-ChildItem "$([Environment]::GetFolderPath('ProgramFilesX86'))/Windows Kits/10/bin/*/x64/makeappx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'Windows SDK MakeAppx.exe not found' }
$null = New-Item -ItemType Directory -Force -Path $Output
$package = Join-Path $Output "IeumOffice-$msixVersion-x64.msix"
$voice = (Get-Content "$PSScriptRoot/../apps/voice/release.json" -Raw | ConvertFrom-Json).released
# the recorder opens the microphone; nothing else of the app needs it
$devices = if ($voice) { '<DeviceCapability Name="microphone" />' } else { '' }
# python-docx reads default.docx. Its expanded duplicate contains OPC relationship
# paths (_rels/*.rels) that MakeAppx rejects as package metadata (0x8007007b).
$templates = 'resources\python\Lib\site-packages\docx\templates'
$manifest = [IO.Path]::GetTempFileName()
$mapping = [IO.Path]::GetTempFileName()
try {
    $xml = [IO.File]::ReadAllText("$assets/AppxManifest.xml").Replace('__VERSION__', $msixVersion.ToString()).Replace('__DEVICE_CAPABILITIES__', $devices)
    [IO.File]::WriteAllText($manifest, $xml, [Text.UTF8Encoding]::new($false))
    # Map the unpacked build without changing the NSIS staging directory.
    $lines = @(
        '[Files]'
        '"{0}" "AppxManifest.xml"' -f $manifest
        foreach ($logo in Get-ChildItem "$assets/StoreAssets/*.png") {
            '"{0}" "StoreAssets\{1}"' -f $logo.FullName, $logo.Name
        }
        foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File -Force) {
            $relative = $file.FullName.Substring($root.Length + 1)
            if ($relative.StartsWith("$templates\default-docx-template\", [StringComparison]::OrdinalIgnoreCase)) { continue }
            if ($relative -in 'resources\app-update.yml','AppxManifest.xml' -or $relative -like 'StoreAssets\*') { continue }
            '"{0}" "{1}"' -f $file.FullName, $relative
        }
    )
    [IO.File]::WriteAllLines($mapping, [string[]]$lines, [Text.Encoding]::UTF8)
    & $tool.FullName pack /f $mapping /p $package /o
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed ($LASTEXITCODE)" }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($path in 'IeumOffice.exe','resources/app.asar','AppxManifest.xml','AppxBlockMap.xml','StoreAssets/Logo50.png','resources/python/Lib/site-packages/docx/templates/default.docx') {
            if (!$zip.GetEntry($path)) { throw "Missing MSIX file: $path" }
        }
        foreach ($path in 'resources/native/ieum-voice-recorder.exe','resources/native/ieum-voice-tool.exe','resources/speech/host/run.mjs') {
            if ([bool]$zip.GetEntry($path) -ne $voice) { throw "Voice notes are released: $voice, but $path is not packed accordingly" }
        }
        if ($zip.GetEntry('resources/app-update.yml')) { throw 'Unexpected updater feed in MSIX' }
    } finally { $zip.Dispose() }
    Get-FileHash -LiteralPath $package
} finally {
    Remove-Item -LiteralPath $mapping, $manifest -Force
}
