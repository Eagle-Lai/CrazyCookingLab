param(
    [string] $Creator = 'C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe',
    [string] $Python = "python",
    [switch] $FullCoverage
)

$ErrorActionPreference = 'Stop'
$projectPath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$creatorRoot = Split-Path -Parent (Resolve-Path -LiteralPath $Creator).Path
$compiler = Join-Path $creatorRoot 'resources/resources/3d/engine/node_modules/typescript/lib/tsc.js'
Push-Location $projectPath
try {
    & node $compiler -p .
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed' }
    & node $compiler --target es2020 --module commonjs --outDir temp/domain assets/scripts/domain/Game.ts assets/scripts/domain/Progress.ts
    if ($LASTEXITCODE -ne 0) { throw 'Domain compile failed' }
    $checks = @('verify-cuisine-levels', 'verify-assets')
    if ($FullCoverage) { $checks += 'verify-cuisine-coverage' }
    foreach ($check in $checks) {
        & node "tools/$check.cjs"
        if ($LASTEXITCODE -ne 0) { throw "$check failed" }
    }
    if ($FullCoverage) {
        & $Python -B -X utf8 config/luban/audit_sources.py
        if ($LASTEXITCODE -ne 0) { throw "Luban source audit failed" }
        # The old rule and mechanism regressions use specific V1.0 IDs and boards.
        $scratchRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
        $fixture = Join-Path $scratchRoot ('CrazyCooking-V10-' + [guid]::NewGuid())
        try {
            Expand-Archive -LiteralPath (Join-Path $projectPath 'config/luban/archive/V1.0.zip') -DestinationPath $fixture
            Push-Location $fixture
            try {
                foreach ($test in @('verify-game','verify-rules','verify-mechanisms','solve-levels','verify-coverage')) {
                    & node (Join-Path $PSScriptRoot "$test.cjs")
                    if ($LASTEXITCODE -ne 0) { throw "V1.0 fixture $test failed" }
                }
            } finally { Pop-Location }
        } finally {
            if ((Test-Path -LiteralPath $fixture) -and
                [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($fixture)).TrimEnd('\') -eq $scratchRoot.TrimEnd('\')) {
                Remove-Item -LiteralPath $fixture -Recurse -Force
            }
        }
    }
} finally {
    Pop-Location
}

