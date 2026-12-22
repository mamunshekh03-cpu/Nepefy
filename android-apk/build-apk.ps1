param(
    [string]$ServerUrl = "https://nepefy.mamunshekh03.workers.dev",
    [string]$VersionName = "2.9.16",
    [int]$VersionCode = 306,
    [string]$Output = ""
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$repo = Split-Path -Parent $root
$build = Join-Path $root "build"

function Find-Jdk {
    # Prefer the bundled JDK 17 first: R8/d8 from build-tools 34 crashes on class
    # files produced by newer javac (JDK 25), even with --release 11.
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "jdk17\extracted"),
        "C:\Program Files\Android\Android Studio\jbr",
        "C:\Program Files\Eclipse Adoptium\jdk-17",
        "C:\Program Files\Java\jdk-17",
        $env:JAVA_HOME
    )
    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        if (Test-Path (Join-Path $candidate "bin\javac.exe")) {
            return $candidate
        }
        if (Test-Path $candidate) {
            $nested = Get-ChildItem $candidate -Directory -Filter "jdk*" -ErrorAction SilentlyContinue |
                Sort-Object Name -Descending | Select-Object -First 1
            if ($nested -and (Test-Path (Join-Path $nested.FullName "bin\javac.exe"))) {
                return $nested.FullName
            }
        }
    }
    throw "JDK not found. Install JDK 17+ or set JAVA_HOME."
}

function Find-Sdk {
    $candidates = @(
        $env:ANDROID_HOME,
        $env:ANDROID_SDK_ROOT,
        (Join-Path $env:LOCALAPPDATA "Android\Sdk")
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path (Join-Path $candidate "platforms"))) {
            return $candidate
        }
    }
    throw "Android SDK not found. Set ANDROID_HOME."
}

$jdk = Find-Jdk
$sdk = Find-Sdk
$javaHome = $jdk
$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk

$java = Join-Path $jdk "bin\java.exe"
$javac = Join-Path $jdk "bin\javac.exe"
$jar = Join-Path $jdk "bin\jar.exe"
$keytool = Join-Path $jdk "bin\keytool.exe"

$platform = Join-Path $sdk "platforms\android-34"
if (-not (Test-Path (Join-Path $platform "android.jar"))) {
    $latestPlatform = Get-ChildItem (Join-Path $sdk "platforms") -Directory |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $latestPlatform) { throw "No Android platform installed. Run: sdkmanager `"platforms;android-34`"" }
    $platform = $latestPlatform.FullName
}
$androidJar = Join-Path $platform "android.jar"

$buildToolsDir = Join-Path $sdk "build-tools\34.0.0"
if (-not (Test-Path (Join-Path $buildToolsDir "aapt2.exe"))) {
    $latestBuildTools = Get-ChildItem (Join-Path $sdk "build-tools") -Directory |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $latestBuildTools) { throw "No Android build-tools installed. Run: sdkmanager `"build-tools;34.0.0`"" }
    $buildToolsDir = $latestBuildTools.FullName
}

$aapt2 = Join-Path $buildToolsDir "aapt2.exe"
$d8 = Join-Path $buildToolsDir "d8.bat"
$zipalign = Join-Path $buildToolsDir "zipalign.exe"
$apksigner = Join-Path $buildToolsDir "apksigner.bat"

foreach ($tool in @($aapt2, $d8, $zipalign, $apksigner, $androidJar, $javac)) {
    if (-not (Test-Path $tool)) { throw "Missing build tool: $tool" }
}

# ZXing core (pure-Java QR decoder) — APK-এর নেটিভ স্ক্যানারের জন্য।
$libsDir = Join-Path $root "libs"
$null = New-Item -ItemType Directory -Force -Path $libsDir
$zxingJar = Join-Path $libsDir "zxing-core-3.5.3.jar"
if (-not (Test-Path $zxingJar)) {
    Write-Host "Downloading ZXing core..."
    $zxingUrl = "https://repo1.maven.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar"
    try {
        Invoke-WebRequest -Uri $zxingUrl -OutFile $zxingJar -UseBasicParsing -ErrorAction Stop
    } catch {
        throw "Failed to download ZXing core from $zxingUrl : $_"
    }
}
if (-not (Test-Path $zxingJar)) { throw "ZXing core jar missing: $zxingJar" }

$ServerUrl = $ServerUrl.Trim()
if (-not ($ServerUrl.StartsWith("http://") -or $ServerUrl.StartsWith("https://"))) {
    throw "ServerUrl must start with http:// or https://"
}
while ($ServerUrl.EndsWith("/")) { $ServerUrl = $ServerUrl.Substring(0, $ServerUrl.Length - 1) }

Write-Host "JDK:        $jdk"
Write-Host "SDK:        $sdk"
Write-Host "Platform:   $platform"
Write-Host "Server URL: $ServerUrl"

if (Test-Path $build) { Remove-Item $build -Recurse -Force }
$null = New-Item -ItemType Directory -Force -Path (Join-Path $build "gen")
$null = New-Item -ItemType Directory -Force -Path (Join-Path $build "classes")
$null = New-Item -ItemType Directory -Force -Path (Join-Path $build "generated\com\nepefy\exchange")

# Default URL + app version are baked into the APK. URL can also be changed inside the app.
$appConfig = @"
package com.nepefy.exchange;

final class AppConfig {
    static final String DEFAULT_URL = "$ServerUrl";
    static final String VERSION_NAME = "$VersionName";
    static final int VERSION_CODE = $VersionCode;

    private AppConfig() {
    }
}
"@
Set-Content -Path (Join-Path $build "generated\com\nepefy\exchange\AppConfig.java") -Value $appConfig -Encoding ASCII

# Inject versionCode/versionName into a build-time manifest copy. aapt2's
# --version-code/--version-name flags are ignored when the manifest already
# declares them, so patch the manifest instead.
$manifestSrc = Join-Path $root "AndroidManifest.xml"
$manifestOut = Join-Path $build "AndroidManifest.xml"
$manifestText = Get-Content -Raw $manifestSrc
$manifestText = [regex]::Replace($manifestText, 'android:versionCode="[^"]*"', "android:versionCode=`"$VersionCode`"")
$manifestText = [regex]::Replace($manifestText, 'android:versionName="[^"]*"', "android:versionName=`"$VersionName`"")
Set-Content -Path $manifestOut -Value $manifestText -Encoding UTF8

Write-Host "Compiling resources..."
& $aapt2 compile --dir (Join-Path $root "res") -o (Join-Path $build "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "Linking resources..."
& $aapt2 link `
    -o (Join-Path $build "app-unsigned.apk") `
    -I $androidJar `
    --manifest $manifestOut `
    -R (Join-Path $build "res.zip") `
    --java (Join-Path $build "gen") `
    --auto-add-overlay `
    --version-code $VersionCode `
    --version-name $VersionName `
    --min-sdk-version 23 `
    --target-sdk-version 34
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "Compiling Java sources..."
$sources = @(
    (Join-Path $root "src\com\nepefy\exchange\MainActivity.java"),
    (Join-Path $root "src\com\nepefy\exchange\NotificationService.java"),
    (Join-Path $root "src\com\nepefy\exchange\QrScanActivity.java"),
    (Join-Path $build "generated\com\nepefy\exchange\AppConfig.java")
)
$generatedR = Join-Path $build "gen\com\nepefy\exchange\R.java"
if (Test-Path $generatedR) { $sources += $generatedR }

$classPath = "$androidJar;$zxingJar"
& $javac -encoding UTF-8 --release 11 -classpath $classPath -d (Join-Path $build "classes") $sources
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "Dexing..."
& $jar cf (Join-Path $build "classes.jar") -C (Join-Path $build "classes") .
if ($LASTEXITCODE -ne 0) { throw "jar failed" }

& $d8 --release --min-api 23 --lib $androidJar --output $build (Join-Path $build "classes.jar") $zxingJar
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "Packaging classes.dex..."
Copy-Item (Join-Path $build "app-unsigned.apk") (Join-Path $build "app-with-dex.apk") -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open((Join-Path $build "app-with-dex.apk"), "Update")
try {
    $existing = $zip.GetEntry("classes.dex")
    if ($existing) { $existing.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        (Join-Path $build "classes.dex"),
        "classes.dex",
        [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
} finally {
    $zip.Dispose()
}

Write-Host "Aligning..."
& $zipalign -f 4 (Join-Path $build "app-with-dex.apk") (Join-Path $build "app-aligned.apk")
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$keystoreDir = Join-Path $root "keystore"
$null = New-Item -ItemType Directory -Force -Path $keystoreDir
$keystore = Join-Path $keystoreDir "nepefy-release.jks"
$alias = "nepefy"
$storePass = "nepefy2026"

if (-not (Test-Path $keystore)) {
    Write-Host "Creating signing key..."
    & $keytool -genkeypair -v `
        -keystore $keystore `
        -storetype PKCS12 `
        -alias $alias `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -storepass $storePass `
        -keypass $storePass `
        -dname "CN=Nepefy Exchange, OU=Mobile, O=Nepefy, L=Dhaka, C=BD" `
        -noprompt
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

if (-not $Output) {
    $Output = Join-Path $root "dist\Nepefy-Exchange.apk"
}
$outputDir = Split-Path -Parent $Output
$null = New-Item -ItemType Directory -Force -Path $outputDir

Write-Host "Signing..."
& $apksigner sign `
    --ks $keystore `
    --ks-key-alias $alias `
    --ks-pass "pass:$storePass" `
    --key-pass "pass:$storePass" `
    --out $Output `
    (Join-Path $build "app-aligned.apk")
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $apksigner verify --verbose $Output
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$publicDir = Join-Path $repo "public\downloads"
$null = New-Item -ItemType Directory -Force -Path $publicDir
Copy-Item $Output (Join-Path $publicDir "nepefy.apk") -Force
Copy-Item $Output (Join-Path $repo "Nepefy-Exchange.apk") -Force

$apk = Get-Item $Output

# Release metadata for the landing page, so the advertised APK version always
# matches the file that is actually served (ASCII JSON, no BOM).
$apkHash = (Get-FileHash $Output -Algorithm SHA256).Hash.ToLower()
$apkMeta = [ordered]@{
    versionName = $VersionName
    versionCode = $VersionCode
    sizeBytes   = $apk.Length
    sha256      = $apkHash
    builtAt     = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
} | ConvertTo-Json
Set-Content -Path (Join-Path $publicDir "nepefy-apk.json") -Value $apkMeta -Encoding ASCII

Write-Host ""
Write-Host "APK built successfully." -ForegroundColor Green
Write-Host "  File:      $($apk.FullName)"
Write-Host "  Size:      $([math]::Round($apk.Length / 1MB, 2)) MB"
Write-Host "  Download:  $ServerUrl/downloads/nepefy.apk"
Write-Host "  Published: $(Join-Path $publicDir 'nepefy.apk')"
Write-Host "  Metadata:  $(Join-Path $publicDir 'nepefy-apk.json')"
