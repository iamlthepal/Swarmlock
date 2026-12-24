# Builds Swarmlock3D-Setup.exe from ..\Build (the game) and ..\Server (run bundle-server.ps1 first).
param([string]$Game = "$PSScriptRoot\..\Build", [string]$Server = "$PSScriptRoot\..\Server", [string]$Out = "$PSScriptRoot\..\Swarmlock3D-Setup.exe")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$Game = (Resolve-Path $Game).Path; $Server = (Resolve-Path $Server).Path; $Out = [IO.Path]::GetFullPath($Out); $new = "$Out.new"
foreach ($n in "$Game\Swarmlock3D.exe", "$Server\node.exe", "$Server\server\index.js") { if (-not (Test-Path $n)) { throw "Missing: $n" } }
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize "/out:$new" /r:System.IO.Compression.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:Microsoft.CSharp.dll /r:System.Core.dll "$PSScriptRoot\Setup.cs"
if ($LASTEXITCODE) { throw 'Compile failed' }
$zipFile = [IO.Path]::GetTempFileName()
try {
    $zip = [IO.Compression.ZipFile]::Open($zipFile, 'Update')
    try {
        foreach ($set in @(@($Game, ''), @($Server, 'Server/'))) {
            Get-ChildItem $set[0] -Recurse -File | Where-Object { $_.FullName -notmatch 'ButDontShipItWithYourGame|DoNotShip|\.log$' } | ForEach-Object {
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $set[1] + $_.FullName.Substring($set[0].Length + 1).Replace('\', '/'), 'Optimal')
            }
        }
    } finally { $zip.Dispose() }
    $o = [IO.File]::Open($new, 'Append'); $i = [IO.File]::OpenRead($zipFile)
    try { $i.CopyTo($o); $b = [BitConverter]::GetBytes([int64]$i.Length); $o.Write($b, 0, 8); $m = [Text.Encoding]::ASCII.GetBytes('SWRMZIP1'); $o.Write($m, 0, 8) } finally { $i.Dispose(); $o.Dispose() }
} finally { Remove-Item $zipFile }
Move-Item -Force $new $Out
'{0}  {1:N0} MB' -f $Out, ((Get-Item $Out).Length / 1MB)
