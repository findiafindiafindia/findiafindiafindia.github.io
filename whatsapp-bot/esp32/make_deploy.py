"""Build the compact on-board file from the annotated source.
Removes comments, docstrings and chatty print() calls (they cost ~8 KB of RAM on the ESP32,
which is what made HTTPS fail). Keeps prints whose text starts with a KEEP prefix."""
import ast, sys
KEEP = ("Free heap", "FOTA", "Google request failed", "App version", "report failed", "Update failed", "Wi-Fi", "CONNECTED", "Display updated", "Unexpected", "render error", "NTP")
def keep(call):
    if not call.args: return False
    a = call.args[0]
    return isinstance(a, ast.Constant) and isinstance(a.value, str) and a.value.startswith(KEEP)
class Strip(ast.NodeTransformer):
    def visit_Expr(self, n):
        v = n.value
        if isinstance(v, ast.Call) and getattr(v.func, 'id', '') == 'print' and not keep(v): return ast.Pass()
        if isinstance(v, ast.Constant) and isinstance(v.value, str): return ast.Pass()
        return n
src = open(sys.argv[1]).read()
tree = Strip().visit(ast.parse(src)); ast.fix_missing_locations(tree)
out = "# Compact build (comments, docstrings and chatty prints removed). Source of truth: retirement_monitor_app_v3.py\n" + ast.unparse(tree) + "\n"
open(sys.argv[2], "w").write(out)
