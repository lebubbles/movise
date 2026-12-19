param(
    [string]$AssetBaseUrl
)

$ErrorActionPreference = 'Stop'

$envFilePath = Join-Path $PSScriptRoot 'build-appcreator24.env'
$configValues = @{}
if (Test-Path -LiteralPath $envFilePath -PathType Leaf) {
    foreach ($line in [System.IO.File]::ReadAllLines($envFilePath)) {
        $trimmedLine = $line.Trim()
        if (-not $trimmedLine -or $trimmedLine.StartsWith('#')) {
            continue
        }

        if ($trimmedLine -match '^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
            $name = $Matches[1]
            $value = $Matches[2].Trim()
            if ($value.Length -ge 2) {
                $firstCharacter = $value.Substring(0, 1)
                $lastCharacter = $value.Substring($value.Length - 1, 1)
                if (($firstCharacter -eq '"' -and $lastCharacter -eq '"') -or ($firstCharacter -eq "'" -and $lastCharacter -eq "'")) {
                    $value = $value.Substring(1, $value.Length - 2)
                }
            }
            $configValues[$name] = $value
        }
    }
}

$configKeys = @(
    'ASSET_BASE_URL',
    'MOVISE_BLOGGER_API_URL',
    'MOVISE_BLOGGER_API_KEY',
    'MOVISE_BLOGGER_URL',
    'FIREBASE_API_KEY',
    'FIREBASE_AUTH_DOMAIN',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_STORAGE_BUCKET',
    'FIREBASE_MESSAGING_SENDER_ID',
    'FIREBASE_APP_ID',
    'FIREBASE_MEASUREMENT_ID'
)
foreach ($name in $configKeys) {
    $environmentValue = [System.Environment]::GetEnvironmentVariable($name)
    if (-not [string]::IsNullOrWhiteSpace($environmentValue)) {
        $configValues[$name] = $environmentValue
    }
}

if ([string]::IsNullOrWhiteSpace($AssetBaseUrl)) {
    $AssetBaseUrl = $configValues['ASSET_BASE_URL']
}

if ([string]::IsNullOrWhiteSpace($AssetBaseUrl)) {
    $AssetBaseUrl = Read-Host 'URL publica donde estan alojados assets y shaka-player'
}
if ([string]::IsNullOrWhiteSpace($AssetBaseUrl)) {
    throw 'Define ASSET_BASE_URL en build-appcreator24.env o proporciona una URL.'
}

$requiredConfigKeys = @(
    'MOVISE_BLOGGER_API_URL',
    'MOVISE_BLOGGER_API_KEY',
    'MOVISE_BLOGGER_URL',
    'FIREBASE_API_KEY',
    'FIREBASE_AUTH_DOMAIN',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_STORAGE_BUCKET',
    'FIREBASE_MESSAGING_SENDER_ID',
    'FIREBASE_APP_ID',
    'FIREBASE_MEASUREMENT_ID'
)
foreach ($name in $requiredConfigKeys) {
    if ([string]::IsNullOrWhiteSpace($configValues[$name])) {
        throw "Define $name en build-appcreator24.env."
    }
}

$assetUri = [System.Uri]$AssetBaseUrl
if (-not $assetUri.IsAbsoluteUri -or ($assetUri.Scheme -ne 'http' -and $assetUri.Scheme -ne 'https')) {
    throw 'La URL base debe ser una URL absoluta que empiece con http:// o https://.'
}
if ($assetUri.Query -or $assetUri.Fragment) {
    throw 'La URL base no puede incluir query strings ni fragmentos.'
}

$assetBase = $assetUri.GetLeftPart([System.UriPartial]::Path).TrimEnd('/')
if ($assetUri.Host -eq 'github.com') {
    $githubPath = @($assetUri.AbsolutePath.Trim('/').Split('/'))
    if ($githubPath.Count -lt 2) {
        throw 'La URL de GitHub debe incluir el usuario y el nombre del repositorio.'
    }

    $githubOwner = $githubPath[0]
    $githubRepository = $githubPath[1] -replace '\.git$', ''
    $githubBranch = 'main'
    if ($githubPath.Count -eq 4 -and $githubPath[2] -eq 'tree') {
        $githubBranch = $githubPath[3]
    } elseif ($githubPath.Count -ne 2) {
        throw 'Usa la URL base del repositorio o la ruta /tree/nombre-rama.'
    }
    $assetBase = "https://cdn.jsdelivr.net/gh/$githubOwner/$githubRepository@$githubBranch"
}

$sourcePath = Join-Path $PSScriptRoot 'movise-template.html'
$outputPath = Join-Path $PSScriptRoot 'movise-template-appcreator24.html'

if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "No se encontro la plantilla: $sourcePath"
}

$source = [System.IO.File]::ReadAllText($sourcePath)

function ConvertTo-JavaScriptStringLiteral {
    param([string]$Value)
    return ConvertTo-Json -InputObject $Value -Compress
}

function Replace-TemplateJavaScriptVariable {
    param(
        [string]$Template,
        [string]$VariableName,
        [string]$Value
    )

    $pattern = '(window\.' + [System.Text.RegularExpressions.Regex]::Escape($VariableName) + '\s*=\s*)"(?:\\.|[^"\\])*"(?=\s*;)'
    if ([System.Text.RegularExpressions.Regex]::Matches($Template, $pattern).Count -ne 1) {
        throw "No se encontro exactamente una variable window.$VariableName en la plantilla."
    }

    $javascriptValue = ConvertTo-JavaScriptStringLiteral -Value $Value
    $replaceValue = {
        param($match)
        return $match.Groups[1].Value + $javascriptValue
    }.GetNewClosure()
    return [System.Text.RegularExpressions.Regex]::Replace(
        $Template,
        $pattern,
        [System.Text.RegularExpressions.MatchEvaluator]$replaceValue
    )
}

foreach ($variableName in @('MOVISE_BLOGGER_API_URL', 'MOVISE_BLOGGER_API_KEY', 'MOVISE_BLOGGER_URL')) {
    $source = Replace-TemplateJavaScriptVariable -Template $source -VariableName $variableName -Value $configValues[$variableName]
}

$firebaseConfigLines = @(
    'window.MOVISE_FIREBASE_CONFIG = {'
    ('    apiKey: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_API_KEY']) + ',')
    ('    authDomain: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_AUTH_DOMAIN']) + ',')
    ('    projectId: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_PROJECT_ID']) + ',')
    ('    storageBucket: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_STORAGE_BUCKET']) + ',')
    ('    messagingSenderId: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_MESSAGING_SENDER_ID']) + ',')
    ('    appId: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_APP_ID']) + ',')
    ('    measurementId: ' + (ConvertTo-JavaScriptStringLiteral -Value $configValues['FIREBASE_MEASUREMENT_ID']))
    '};'
)
$firebaseConfigBlock = $firebaseConfigLines -join [System.Environment]::NewLine
$firebaseConfigPattern = '(?s)window\.MOVISE_FIREBASE_CONFIG\s*=\s*\{.*?\};'
if ([System.Text.RegularExpressions.Regex]::Matches($source, $firebaseConfigPattern).Count -ne 1) {
    throw 'No se encontro exactamente una configuracion window.MOVISE_FIREBASE_CONFIG en la plantilla.'
}
$replaceFirebaseConfig = {
    param($match)
    return $firebaseConfigBlock
}.GetNewClosure()
$source = [System.Text.RegularExpressions.Regex]::Replace(
    $source,
    $firebaseConfigPattern,
    [System.Text.RegularExpressions.MatchEvaluator]$replaceFirebaseConfig
)

$assetPathPattern = '(["''])(?:/)?(assets|shaka-player)/'
$assetPathMatches = [System.Text.RegularExpressions.Regex]::Matches($source, $assetPathPattern)
if ($assetPathMatches.Count -eq 0) {
    throw 'No se encontraron rutas locales de assets o shaka-player para convertir.'
}

$replaceAssetPath = [System.Text.RegularExpressions.MatchEvaluator]{
    param($match)
    return $match.Groups[1].Value + $assetBase + '/' + $match.Groups[2].Value + '/'
}
$builtTemplate = [System.Text.RegularExpressions.Regex]::Replace($source, $assetPathPattern, $replaceAssetPath)

$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outputPath, $builtTemplate, $utf8WithoutBom)

Write-Host "Plantilla creada: $outputPath"
Write-Host "Rutas convertidas: $($assetPathMatches.Count)"
Write-Host "URL base de recursos: $assetBase"
