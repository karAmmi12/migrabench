# Témoins de la sonde hors réseau (ADR 0013) : même montage que agy-adapter.sh.
node /probe/stub.mjs > /tmp/stub.log 2>&1 &
sleep 1
cd /work
export GEMINI_API_KEY=fake-probe-key GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9000 HTTPS_PROXY=http://127.0.0.1:9001 HTTP_PROXY=http://127.0.0.1:9001 NO_PROXY=127.0.0.1,localhost
BASE='"modelProvider":"gemini","enableTerminalSandbox":false'
CUSTOM="{$BASE,\"customModelsConfig\":{\"customModels\":{\"gemini-3.5-flash-lite\":{\"modelName\":\"gemini-api://gemini-3.5-flash-lite\",\"label\":\"gemini-3.5-flash-lite\"}}}}"
DOC="{$BASE,\"customModelsConfig\":{\"customModels\":[{\"modelName\":\"gemini-api://generativelanguage.googleapis.com/models/gemini-3.5-flash-lite\",\"label\":\"gemini-3.5-flash-lite\"}]}}"
run() {
  echo "=== $1"
  n=$(wc -l < /tmp/stub.log)
  shift
  timeout 60 agy -p hi "$@" --dangerously-skip-permissions --output-format stream-json --log-file /dev/stderr > /tmp/out 2>/tmp/err
  echo "exit=$?"
  grep -o '^Error: [^{]*' /tmp/err | head -1
  grep '"event":"result"' /tmp/out | grep -o '"status":"[A-Z]*"\|is not recognized[^\\]*\|is not supported[^\\]*' | head -2
  tail -n +$((n+1)) /tmp/stub.log | grep -o '"url":"[^"]*"\|"generationConfig":{[^}]*}}' | sort | uniq -c
}
run "known list, no custom model" --model gemini-3.5-flash-lite --effort high --settings "{$BASE}"
run "known list, no custom model, no --effort" --model gemini-3.5-flash-lite --settings "{$BASE}"
run "form of the settings page (a list, with a base URL)" --model gemini-3.5-flash-lite --effort high --settings "$DOC"
run "custom model, --effort high" --model gemini-3.5-flash-lite --effort high --settings "$CUSTOM"
run "custom model, --effort xhigh" --model gemini-3.5-flash-lite --effort xhigh --settings "$CUSTOM"
run "custom model, no --effort" --model gemini-3.5-flash-lite --settings "$CUSTOM"
