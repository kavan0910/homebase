#!/bin/bash
# Security checks for Wi-Fi access (server/lan.mjs) against a test server: PORT=4188 node server/start.mjs
# Uses this Mac's own Wi-Fi address as the "phone". Leaves Wi-Fi access OFF when done.
L=http://127.0.0.1:4188; IP=$(ipconfig getifaddr en0); W=http://$IP:4181
J=(-H 'x-homebase: 1' -H 'content-type: application/json')
pass=0; fail=0
t(){ if [[ "$2" == $3 ]]; then echo "PASS  $1  ($2)"; pass=$((pass+1)); else echo "FAIL  $1  (got: $2, want: $3)"; fail=$((fail+1)); fi; }
code(){ curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$@"; }
admin(){ curl -s "${J[@]}" -X POST $L/api/admin/wifi -d "$1"; }

admin '{"enabled":false}' >/dev/null; sleep 0.5
t "Wi-Fi port closed while off" "$(code $W/)" "000"
admin '{"enabled":true}' >/dev/null; sleep 0.5
t "unpaired: app shows the pairing page" "$(curl -s $W/ | grep -c 'Pair this device')" "1"
t "unpaired: API refused" "$(code $W/api/sessions)" "401"
t "unpaired: files refused" "$(code $W/files/~/Documents/Code/homebase-redesign/README.md)" "401"
t "spoofed Host: localhost refused" "$(code -H 'Host: localhost' $W/api/sessions)" "401"
t "spoofed Host: localhost:4180 refused" "$(code -H 'Host: localhost:4180' $W/api/admin)" "401"
t "spoofed Tailscale-User-Login refused" "$(code -H 'Tailscale-User-Login: me@example.com' $W/api/sessions)" "401"
t "unpaired: terminal websocket refused" "$(code -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' $W/ws/terminal/00000000-0000-4000-8000-000000000000)" "403"
t "main port not reachable over Wi-Fi" "$(code http://$IP:4188/)" "000"
CODE=$(curl -s $L/api/admin | python3 -c 'import json,sys;print(json.load(sys.stdin)["wifi"]["code"])')
JAR=$(mktemp); 
t "right code pairs (any case, dashes optional)" "$(curl -s -c $JAR -o /dev/null -w '%{http_code}' -A 'Mozilla/5.0 (iPhone)' -X POST $W/wifi/pair --data-urlencode "code=$(echo $CODE | tr -d - | tr A-Z a-z)")" "303"
t "cookie is HttpOnly" "$(grep -c '^#HttpOnly_.*hb_wifi' $JAR)" "1"
t "paired: app loads" "$(code -b $JAR $W/)" "200"
t "paired: API works" "$(code -b $JAR $W/api/sessions)" "200"
t "paired: counts as unlocked" "$(curl -s -b $JAR $W/api/lock/status | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["unlocked"], d["local"])')" "True False"
t "paired: settings view hides the code" "$(curl -s -b $JAR $W/api/admin | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d["wifi"].get("code"), d["wifiDevice"])')" "None True"
t "paired: cannot turn the Face ID lock off" "$(code -b $JAR "${J[@]}" -H "Origin: http://$IP:4181" -X POST $W/api/admin/lock -d '{"enabled":false}')" "403"
t "paired: cannot change Wi-Fi access" "$(code -b $JAR "${J[@]}" -H "Origin: http://$IP:4181" -X POST $W/api/admin/wifi -d '{"enabled":false}')" "403"
t "paired: cannot add a Face ID device" "$(code -b $JAR "${J[@]}" -H "Origin: http://$IP:4181" -X POST $W/api/admin/devices -d '{}')" "403"
t "paired: cross-site request refused" "$(code -b $JAR "${J[@]}" -H 'Origin: http://evil.example' -X POST $W/api/sessions -d '{}')" "403"
t "forged cookie refused" "$(code -H 'Cookie: hb_wifi=abc.def' $W/api/sessions)" "401"
for i in 1 2 3 4 5; do last=$(code -X POST $W/wifi/pair --data-urlencode "code=WRONG-$i"); done
t "wrong code refused" "$last" "401"
t "after 5 wrong codes, even the right one waits" "$(code -X POST $W/wifi/pair --data-urlencode "code=$CODE")" "429"
admin '{"rotate":true}' >/dev/null
t "new code forgets paired devices" "$(code -b $JAR $W/api/sessions)" "401"
admin '{"enabled":false}' >/dev/null; sleep 0.5
t "turning it off closes the port" "$(code $W/)" "000"
t "lan.json readable only by you" "$(stat -f '%Sp' data/lan.json)" "-rw-------"
rm -f $JAR
echo "$pass passed, $fail failed"
