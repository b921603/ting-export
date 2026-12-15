#!/usr/bin/env bash
# ting-export 一行安裝（Debian/Ubuntu VPS，含 Oracle Cloud 免費層）：
#   curl -fsSL https://raw.githubusercontent.com/b921603/ting-export/main/deploy/oracle-vm.sh | sudo bash
# 裝完即是一個常駐的自架網頁服務：http://<你的VM-IP>:8787
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "請用 sudo/root 執行"; exit 1; }

echo "[1/4] 安裝 Node.js 20…"
if command -v node >/dev/null 2>&1 && [ "$(node -p 'parseInt(process.versions.node)')" -ge 18 ]; then
  echo "  已有 Node $(node -v)，跳過"
else
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "[2/4] 下載 ting-export…"
rm -rf /opt/ting-export
git clone --depth 1 https://github.com/b921603/ting-export.git /opt/ting-export
cd /opt/ting-export

echo "[3/4] 安裝 systemd 服務…"
cat > /etc/systemd/system/ting-export.service <<EOF
[Unit]
Description=Ting subscription tree export & reconcile service
After=network.target

[Service]
ExecStart=/usr/bin/env PORT=8787 HOST=0.0.0.0 /usr/bin/node /opt/ting-export/server.cjs
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now ting-export

echo "[4/4] 健康檢查…"
sleep 2
curl -fsS http://127.0.0.1:8787/health >/dev/null && echo "  本機服務 OK"

WAN_IP="$(curl -fsS --max-time 5 ifconfig.me || echo '<你的VM公IP>')"
echo
echo "✅ 完成！網址：http://${WAN_IP}:8787"
echo "   若外部連不上，請在主控台開啟 TCP 8787 入站規則。"
echo "   建議搭配 Caddy 加上 HTTPS（ting-export.你的域名 { reverse_proxy 127.0.0.1:8787 }）。"
