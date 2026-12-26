# Records assets/demo.gif. Run on the host, from the repo root, with parrock already built,
# PHALA_AI_API_KEY exported and no container running for /tmp/my-project: vhs assets/demo.tape
Output assets/demo.gif

Set Shell bash
Set Width 1000
Set Height 620
Set FontSize 16
Set Padding 20
Set Framerate 15
Set TypingSpeed 60ms
Set WaitTimeout 120s
Set Theme { "background": "#1e1e2e", "foreground": "#cdd6f4", "cursor": "#f5e0dc", "black": "#45475a", "red": "#f38ba8", "green": "#a6e3a1", "yellow": "#f9e2af", "blue": "#89b4fa", "magenta": "#f5c2e7", "cyan": "#94e2d5", "white": "#a6adc8", "brightBlack": "#585b70", "brightRed": "#f37799", "brightGreen": "#89d88b", "brightYellow": "#ebd391", "brightBlue": "#74a8fc", "brightMagenta": "#f2aede", "brightCyan": "#6bd7ca", "brightWhite": "#bac2de" }

# A small project with a bug for the agent to fix.
Hide
Type "mkdir -p /tmp/my-project && cd /tmp/my-project" Enter
Type "echo 'def total(prices): return sum(prices[1:])' > cart.py" Enter
Type `printf 'from cart import total\nassert total([5, 10]) == 15\nprint("passed")\n' > test_cart.py` Enter
Type "clear" Enter
Sleep 500ms
Show

Type "parrock" Sleep 400ms Enter
Wait+Screen /Welcome!/
Wait /workspace\$/
Sleep 3s

Type "clear" Enter
Type "ls ~/.ssh   # your keys are not in here" Sleep 400ms Enter
Sleep 2s

Type "ocp" Sleep 400ms Enter
Wait+Screen /gateway verified/
Sleep 1500ms

Type "/models-browser" Sleep 600ms Enter
Wait+Screen /MODEL/
Sleep 2s
Type "deepseek" Sleep 2500ms Enter
# The pick lands in OpenCode's own model picker, which then asks for a reasoning variant.
Wait+Screen /Select model/
Sleep 1500ms
Enter
Wait+Screen /Select variant/
Sleep 1s
Enter
Sleep 1500ms

Type "test_cart.py fails, fix it" Sleep 400ms Enter
# OpenCode adds the elapsed time once the whole response is finished.
Wait+Screen@300s /Build.* [0-9.]+s\b/
Wait+Screen /receipts: [0-9]+ verified(\s|$)/
Sleep 5s

# Clean up off camera.
Hide
Type "/exit" Sleep 400ms Enter
Wait /workspace\$/
Type "exit" Enter
Sleep 1s
Type "parrock --down" Enter
Sleep 3s
