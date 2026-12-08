from playwright.sync_api import sync_playwright
import json
F='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_67a784a1/schema/examples/v2/valid/ac5-parallel-coils.json'
OUT='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_67a784a1/docs/tasks/t_67a784a1/tester'
def load(pg):
    pg.on('dialog',lambda d:d.accept())
    pg.goto('http://localhost:5173'); pg.wait_for_timeout(800)
    pg.set_input_files('input[type=file]',F); pg.wait_for_timeout(1200)
def rects(pg):
    return pg.evaluate("Object.fromEntries([...document.querySelectorAll('.component-node')].map(e=>{const r=e.getBoundingClientRect();return [e.dataset.nodeId,[r.x+r.width/2,r.y+r.height/2]]}))")
