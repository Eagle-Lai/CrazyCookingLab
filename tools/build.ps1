param(
    [ValidateSet('web-mobile', 'wechatgame')]
    [string] $Platform = 'web-mobile',

    [string] $Creator = 'C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe',

    [string] $AppId
)

$ErrorActionPreference = 'Stop'
$projectPath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$creatorPath = (Resolve-Path -LiteralPath $Creator).Path
$buildTemp = Join-Path $projectPath 'temp'
New-Item -Path $buildTemp -ItemType Directory -Force | Out-Null
$buildLog = Join-Path $buildTemp "$Platform-build.log"
$buildOptions = [ordered]@{
    platform = $Platform
    outputName = $Platform
    buildPath = 'project://build'
    startScene = 'd18b40d1-2fa2-43fa-925d-054bb3bb369e'
    debug = $false
    logDest = $buildLog
    useSplashScreen = $false
}
if ($Platform -eq 'wechatgame') {
    $buildOptions['mainBundleCompressionType'] = 'subpackage'
    if ($AppId) {
        $buildOptions['packages'] = @{ wechatgame = @{ appid = $AppId; orientation = 'portrait' } }
    }
}
$optionsPath = Join-Path $buildTemp "$Platform-build.json"
$buildOptions | ConvertTo-Json -Depth 15 | Set-Content -Encoding utf8NoBOM -LiteralPath $optionsPath
$runner = Start-Process -FilePath $creatorPath -ArgumentList @('--project', ('"' + $projectPath + '"'),
    '--build', ('"configPath=' + $optionsPath + '"')) -WindowStyle Hidden -PassThru -Wait
if ($runner.ExitCode -ne 36) {
    throw "Creator build failed with exit code $($runner.ExitCode). See $buildLog"
}
Write-Output (Join-Path $projectPath "build/$Platform")

