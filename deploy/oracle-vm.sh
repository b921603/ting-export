#!/usr/bin/env bash
# ting-export 一行安裝（Debian/Ubuntu VPS，含 Oracle Cloud 免費層）：
#   curl -fsSL https://raw.githubusercontent.com/b921603/ting-export/main/deploy/oracle-vm.sh | sudo bash
# 裝完即是一個常駐的公開網站：http://<你的VM-IP>:8787
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "請用 sudo/root 執行"; exit 1; }

echo "[1/5] 安裝 Node.js 20…"
if command -v node >/dev/null 2>&1 && [ "$(node -p 'parseInt(process.versions.node)')" -ge 16 ]; then
  echo "  已有 Node $(node -v)，跳過"
else
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "[2/5] 下載 ting-export…"
rm -rf /opt/ting-export
git clone --depth 1 https://github.com/b921603/ting-export.git /opt/ting-export
cd /opt/ting-export

echo "[3/5] 準備執行元件（首次約 30-60 秒）…"
node lib/setup-runtime.cjs
RUNTIME="$(node -p "require('os').homedir()")/.ting-export/runtime.node"

echo "[4/5] 安裝 systemd 服務…"
cat > /etc/systemd/system/ting-export.service <<EOF
[Unit]
Description=Ting subscription export (public web)
After=network.target

[Service]
ExecStart=/usr/bin/env TING_RUNTIME=${RUNTIME} PORT=8787 HOST=0.0.0.0 /usr/bin/node /opt/ting-export/server.cjs
Restart=always
RestartSec=5
# 帳密不落盤不進 journal：關閉標準輸出的持久化只留必要訊息
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/root/.ting-export

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now ting-export

echo "[5/5] 健康檢查…"
sleep 2
curl -fsS http://127.0.0.1:8787/health >/dev/null && echo "  本機服務 OK"

WAN_IP="$(curl -fsS --max-time 5 ifconfig.me || echo '<你的VM公IP>')"
echo
echo "✅ 完成！公開網址：http://${WAN_IP}:8787"
echo "   若外部連不上，請開防火牆："
echo "     - Oracle Cloud 主控台 → VNIC → Security List → 加 Ingress Rule：TCP 8787 (0.0.0.0/0)"
echo "     - VM 內：iptables 已由 Oracle 預設管理（Security List 開了即可）"
echo "   建議：用 Caddy 反代加上 HTTPS（一行：ting-export.你的域名 { reverse_proxy 127.0.0.1:8787 }）"
