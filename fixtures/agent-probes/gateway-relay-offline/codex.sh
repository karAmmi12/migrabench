node /probe/stub.mjs > /tmp/stub.log 2>&1 &
sleep 1
cd /work
export CODEX_API_KEY=sk-fake-probe HTTPS_PROXY=http://127.0.0.1:9001 HTTP_PROXY=http://127.0.0.1:9001 NO_PROXY=127.0.0.1,localhost
timeout 60 codex exec --json --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check -c 'openai_base_url="http://127.0.0.1:9000/v1"' --model gpt-5.5 -c 'model_reasoning_effort="high"' "hi" >/tmp/out 2>/tmp/err
echo "exit=$?"; cut -c1-300 /tmp/out | head -12; echo "--- stub"; grep -o '"method":"[A-Z]*","url":"[^"]*"\|proxyConnect":"[^"]*"\|"keys":\[[^]]*\]\|"model":"[^"]*"' /tmp/stub.log | head -3; grep "\"method\":\"POST\"" /tmp/stub.log | head -1 | grep -o "toolShapes.*\|reasoning.\{0,60\}" | cut -c1-900; grep "\"method\":\"POST\"" /tmp/stub.log | head -1 | cut -c1-200; grep -c "\"method\":\"POST\"" /tmp/stub.log
