# Generates a persistent Android release signing keystore in .signing/ (gitignored)
# and prints ready-to-copy GitHub Actions secret values into .signing/GITHUB_SECRETS.txt.

param(
    [string]$Password = "",
    [string]$Alias = "streaksaver"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$signingDir = Join-Path $repoRoot ".signing"
New-Item -ItemType Directory -Force -Path $signingDir | Out-Null

$keystorePath = Join-Path $signingDir "streaksaver.keystore"
$secretsPath = Join-Path $signingDir "GITHUB_SECRETS.txt"

if ([string]::IsNullOrWhiteSpace($Password)) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] 18
    $rng.GetBytes($bytes)
    $Password = [Convert]::ToBase64String($bytes).Replace("+", "A").Replace("/", "B").Replace("=", "")
}

$keytool = Get-Command keytool -ErrorAction SilentlyContinue
if ($keytool) {
    if (Test-Path $keystorePath) { Remove-Item -Force $keystorePath }
    & $keytool.Source -genkeypair -v `
        -keystore $keystorePath `
        -alias $Alias `
        -keyalg RSA -keysize 2048 -validity 10000 `
        -storepass $Password -keypass $Password `
        -dname "CN=Streak Saver, OU=Android, O=IbrahimAchmadYamin, L=Jakarta, S=DKI, C=ID"
    if ($LASTEXITCODE -ne 0) {
        throw "keytool failed with exit code $LASTEXITCODE"
    }
    Write-Host "Generated keystore via keytool."
}
else {
    Write-Host "keytool not found — trying in-memory .NET PKCS#12 generator..."
    $generated = $false
    try {
        $rsa = [System.Security.Cryptography.RSA]::Create(2048)
        $dn = New-Object System.Security.Cryptography.X509Certificates.X500DistinguishedName "CN=Streak Saver, OU=Android, O=IbrahimAchmadYamin, L=Jakarta, S=DKI, C=ID"
        $req = New-Object System.Security.Cryptography.X509Certificates.CertificateRequest ($dn, $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $now = [DateTimeOffset]::UtcNow
        $cert = $req.CreateSelfSigned($now.AddDays(-1), $now.AddYears(25))
        $pfxBytes = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12, $Password)
        [System.IO.File]::WriteAllBytes($keystorePath, $pfxBytes)
        $generated = $true
        Write-Host "Generated PKCS#12 keystore in-memory via .NET CertificateRequest."
    }
    catch {
        Write-Host "In-memory CertificateRequest unavailable ($($_.Exception.Message)); falling back to Cert:\CurrentUser\My..."
    }

    if (-not $generated) {
        $cert = New-SelfSignedCertificate `
            -Type CodeSigningCert `
            -Subject "CN=Streak Saver, OU=Android, O=IbrahimAchmadYamin, L=Jakarta, S=DKI, C=ID" `
            -FriendlyName $Alias `
            -KeyAlgorithm RSA `
            -KeyLength 2048 `
            -HashAlgorithm SHA256 `
            -NotAfter (Get-Date).AddYears(25) `
            -CertStoreLocation "Cert:\CurrentUser\My"

        try {
            $securePass = ConvertTo-SecureString -String $Password -Force -AsPlainText
            Export-PfxCertificate -Cert $cert -FilePath $keystorePath -Password $securePass | Out-Null
        }
        finally {
            Remove-Item -Path $cert.PSPath -Force -ErrorAction SilentlyContinue
        }
        Write-Host "Generated PKCS#12 keystore successfully."
    }
}

$base64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($keystorePath))
$instructions = @"
GitHub Repository Secrets Setup (DO NOT COMMIT THIS FILE)
=========================================================
Repo Settings -> Secrets and variables -> Actions -> New repository secret

1. Name:  ANDROID_SIGNING_PASSWORD
   Value: $Password

2. Name:  ANDROID_KEYSTORE_BASE64
   Value: $base64

Keystore file saved at: $keystorePath
Alias: $Alias
"@

Set-Content -Path $secretsPath -Value $instructions -Encoding UTF8
Write-Host ""
Write-Host "Saved keystore: $keystorePath"
Write-Host "Saved secrets guide: $secretsPath"
Write-Host "IMPORTANT: .signing/ is gitignored. Never commit these files!"
