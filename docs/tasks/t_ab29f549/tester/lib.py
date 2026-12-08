from playwright.sync_api import sync_playwright
F='/Users/jwiens/hermes-workspace/repos/fluid/.worktrees/t_ab29f549/schema/examples/v2/valid/ac5-parallel-coils.json'
def load(pg):
    pg.on('dialog',lambda d:d.accept())
    pg.goto('http://127.0.0.1:5173'); pg.wait_for_timeout(800)
    pg.set_input_files('input[type=file]',F); pg.wait_for_timeout(1200)
