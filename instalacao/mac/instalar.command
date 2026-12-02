#!/bin/bash
set -u
cd "$(dirname "$0")"

echo "Instalação da urna no Mac"
echo "O sistema continua no computador central. Este Mac só abre a urna, o QZ Tray e a impressora."
echo

read -r -p "IP do computador central (ex.: 192.168.0.10): " IP
read -r -p "Identificador da urna (ex.: SECAO-1): " ID
if [ -z "$IP" ] || [ -z "$ID" ]; then
  echo "IP e identificador são obrigatórios."
  exit 1
fi

URL="http://${IP}:4200/urna/${ID}"
if [ "$(uname -m)" = "arm64" ]; then
  PACOTE="qz-tray-2.3.0+1-arm64.pkg"
else
  PACOTE="qz-tray-2.3.0+1-x86_64.pkg"
fi
DESTINO="$HOME/Downloads/$PACOTE"
ORIGEM="https://github.com/qzind/tray/releases/download/v2.3.0/${PACOTE//+/%2B}"

if [ -d "/Applications/QZ Tray.app" ]; then
  echo "QZ Tray já está instalado."
else
  echo "Baixando o QZ Tray..."
  curl -fL --retry 3 -o "$DESTINO" "$ORIGEM" || {
    echo "Não foi possível baixar o QZ Tray. Baixe em https://qz.io/download/ e rode este script de novo."
    exit 1
  }
  open "$DESTINO"
  echo "Conclua o instalador do QZ Tray. Quando ele fechar, aperte Enter."
  read -r
fi

open -a "QZ Tray" || echo "Abra o QZ Tray manualmente depois da instalação."

echo
echo "Impressoras já cadastradas:"
lpstat -p 2>/dev/null || echo "Nenhuma fila encontrada."
echo
echo "Dispositivos USB vistos pelo Mac:"
lpinfo -v 2>/dev/null | grep -i -E 'usb|epson' || echo "Nenhum dispositivo USB listado. Confira o cabo da TM-T20."
echo
read -r -p "URI usb:// da Epson para criar a fila TM_T20_RAW (Enter para pular): " URI
if [ -n "$URI" ]; then
  PPD="$(cd "$(dirname "$0")" && pwd)/tm-t20-raw.ppd"
  # O macOS não aceita mais "lpadmin -m raw". Este PPD só repassa os bytes ESC/POS.
  sudo lpadmin -p TM_T20_RAW -E -v "$URI" -P "$PPD" -o printer-is-shared=false \
    && sudo cupsenable TM_T20_RAW \
    && sudo cupsaccept TM_T20_RAW \
    && echo "Fila TM_T20_RAW criada." \
    || echo "A fila não foi criada. Na aba Impressora, escolha o nome que o Mac mostrar."
fi

ATALHO="$HOME/Desktop/Abrir Urna.command"
cat > "$ATALHO" <<EOF
#!/bin/bash
open "$URL"
EOF
chmod +x "$ATALHO"

echo
echo "Atalho criado na mesa: Abrir Urna"
echo "Endereço: $URL"
echo
echo "Falta, neste Mac:"
echo "1. QZ Tray → Advanced → Site Manager → + → Create New."
echo "2. No navegador, abra http://${IP}:4200, entre na Administração e na aba Impressora."
echo "3. Cole o certificado e a chave, busque a impressora, salve e teste."
echo "4. No aviso, marque Remember e clique em Allow."
echo "O passo a passo completo está em passo-a-passo-mac.md."
