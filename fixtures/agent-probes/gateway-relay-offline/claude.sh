node /probe/stub.mjs > /tmp/stub.log 2>&1 &
sleep 1
cd /work
export HTTPS_PROXY=http://127.0.0.1:9001 HTTP_PROXY=http://127.0.0.1:9001 NO_PROXY=127.0.0.1,localhost
[ "$MODE" = tunnel ] || export ANTHROPIC_BASE_URL=http://127.0.0.1:9000
start=$(date +%s)
timeout 120 claude -p "hi" --model claude-sonnet-5-5 --effort ${EFFORT:-high} --permission-mode bypassPermissions --output-format stream-json --verbose > /tmp/out 2>/tmp/err
echo "exit=$? seconds=$(( $(date +%s) - start ))"
echo "--- stdout"; cut -c1-700 /tmp/out
echo "--- stub"; cut -c1-1500 /tmp/stub.log
echo "--- stderr"; head -c 1500 /tmp/err
