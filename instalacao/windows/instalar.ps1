$ErrorActionPreference = "Stop"

Write-Host "Instalação da urna no Windows"
Write-Host "O sistema continua no computador central. Este Windows só abre a urna, o QZ Tray e a impressora."
Write-Host ""

$ip = Read-Host "IP do computador central (ex.: 192.168.0.10)"
$id = Read-Host "Identificador da urna (ex.: SECAO-1)"
if ([string]::IsNullOrWhiteSpace($ip) -or [string]::IsNullOrWhiteSpace($id)) {
  throw "IP e identificador são obrigatórios."
}

$url = "http://${ip}:4200/urna/${id}"
$arquitetura = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x86_64" }
$pacote = "qz-tray-2.3.0+1-$arquitetura.exe"
$destino = Join-Path $env:USERPROFILE "Downloads\$pacote"
$origem = "https://github.com/qzind/tray/releases/download/v2.3.0/$([uri]::EscapeDataString($pacote))"
$qz = @(
  "$env:ProgramFiles\QZ Tray\qz-tray.exe",
  "${env:ProgramFiles(x86)}\QZ Tray\qz-tray.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($qz) {
  Write-Host "QZ Tray já está instalado."
} else {
  Write-Host "Baixando o QZ Tray..."
  Invoke-WebRequest -Uri $origem -OutFile $destino -UseBasicParsing
  Start-Process -FilePath $destino -Wait
  $qz = @(
    "$env:ProgramFiles\QZ Tray\qz-tray.exe",
    "${env:ProgramFiles(x86)}\QZ Tray\qz-tray.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if ($qz) {
  Start-Process -FilePath $qz
} else {
  Write-Host "Abra o QZ Tray manualmente depois da instalação."
}

Write-Host ""
Write-Host "Impressoras deste Windows:"
Get-Printer | Select-Object Name, PortName, DriverName | Format-Table -AutoSize

$mesa = [Environment]::GetFolderPath("Desktop")
$atalho = Join-Path $mesa "Abrir Urna.lnk"
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($atalho)
$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) {
  $link.TargetPath = $chrome
  $link.Arguments = "--app=$url"
} else {
  $link.TargetPath = $url
}
$link.Save()

Write-Host ""
Write-Host "Atalho criado na área de trabalho: Abrir Urna"
Write-Host "Endereço: $url"
Write-Host ""
Write-Host "Falta, neste Windows:"
Write-Host "1. QZ Tray -> Advanced -> Site Manager -> + -> Create New."
Write-Host "2. No navegador, abra http://${ip}:4200, entre na Administração e na aba Impressora."
Write-Host "3. Cole o certificado e a chave, busque a impressora, salve e teste."
Write-Host "4. No aviso, marque Remember e clique em Allow."
Write-Host "O passo a passo completo está em passo-a-passo-windows.md."
