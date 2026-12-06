node /probe/stub.mjs > /tmp/stub.log 2>&1 &
sleep 1
cd /work
export GEMINI_API_KEY=fake-probe-key GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:9000 HTTPS_PROXY=http://127.0.0.1:9001 HTTP_PROXY=http://127.0.0.1:9001 NO_PROXY=127.0.0.1,localhost
timeout 60 agy -p "hi" --model gemini-3.5-flash-lite --effort high --dangerously-skip-permissions --output-format stream-json --log-file /dev/stderr --settings "$(cat /probe/settings.json)" > /tmp/out 2>/tmp/err
echo "exit=$?"
grep "\"event\":\"result\"" /tmp/out | cut -c1-200
grep -o '"url":"[^"]*"\|"generationConfig":{[^}]*}}' /tmp/stub.log | sort | uniq -c
grep -o 'label="[^"]*"' /tmp/err | sort | uniq -c
