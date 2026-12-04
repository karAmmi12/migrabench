node /probe/stub.mjs > /tmp/stub.log 2>&1 &
sleep 1
cd /work
export GEMINI_API_KEY=fake-probe-key GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9000 HTTPS_PROXY=http://127.0.0.1:9001 HTTP_PROXY=http://127.0.0.1:9001 NO_PROXY=127.0.0.1,localhost
start=$(date +%s)
timeout 60 agy -p "hi" --model gemini-4-hydrogen-high --effort ${EFFORT:-high} --dangerously-skip-permissions --output-format stream-json --log-file /dev/stderr --settings '{"modelProvider":"gemini","enableTerminalSandbox":false}' > /tmp/out 2>/tmp/err
echo "exit=$? seconds=$(( $(date +%s) - start ))"
echo "--- stdout"; grep -v '"event":"init"' /tmp/out
echo "--- stub"; cat /tmp/stub.log
echo "--- tool log (filtered)"; grep -i -E 'play\.google|proxy|403|forbidden|model|thinking|effort|http' /tmp/err | cut -c1-300 | head -60
