# Puts the game server and its own copy of Node into ..\Server, for shipping with the 3D game.
param([Parameter(Mandatory)][string]$Source, [string]$Out, [string]$Node = 'C:\Program Files\nodejs')
$ErrorActionPreference = 'Stop'
if (-not $Out) { $Out = Join-Path (Split-Path $PSScriptRoot) 'Server' }   # $PSScriptRoot can be empty inside param()
$Out = [IO.Path]::GetFullPath($Out)
foreach ($n in 'server\index.js', 'public\index.html', 'package.json') { if (-not (Test-Path "$Source\$n")) { throw "Not the game's folder: $n is missing in $Source" } }
if (-not (Test-Path "$Source\node_modules\ws\package.json")) { throw "Run npm install in $Source first" }
New-Item -ItemType Directory -Force $Out, "$Out\node_modules" | Out-Null
foreach ($d in 'server', 'public', 'node_modules\ws') { robocopy "$Source\$d" "$Out\$d" /MIR /NJH /NJS /NFL /NDL /NP | Out-Null; if ($LASTEXITCODE -ge 8) { throw "Copy failed: $d" } }
Copy-Item "$Source\package.json" $Out
Copy-Item "$Node\node.exe" $Out
Copy-Item "$PSScriptRoot\NODE-LICENSE.txt" $Out
"{0}: {1:N0} MB" -f $Out, ((Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB)
exit 0
