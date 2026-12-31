import json
import os
import time
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

OUT = Path("ui-shots")
OUT.mkdir(exist_ok=True)
PW = os.environ["ADMIN_PREVIEW_PW"]

def make_driver(w=1440, h=1000, dark=False):
    opts = Options()
    opts.binary_location = "/usr/bin/google-chrome"
    opts.add_argument("--headless=new")
    opts.add_argument("--no-sandbox")
    opts.add_argument("--disable-dev-shm-usage")
    opts.add_argument("--disable-gpu")
    opts.add_argument("--hide-scrollbars")
    opts.add_argument(f"--window-size={w},{h}")
        opts.add_argument("--lang=zh-CN")
    return webdriver.Chrome(options=opts)
    return webdriver.Chrome(options=opts)

def shot(driver, name):
    driver.execute_script("return document.fonts.ready")
    time.sleep(0.6)
    height = driver.execute_script("return Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)")
    driver.set_window_size(driver.get_window_size()["width"], min(max(height, 900), 3800))
    time.sleep(0.25)
    driver.save_screenshot(str(OUT / f"{name}.png"))
    driver.set_window_size(driver.get_window_size()["width"], 1000)

# Public site
pub = make_driver(1440, 1000)
pub.get("http://127.0.0.1:5500/")
WebDriverWait(pub, 10).until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".hero-title")))
pub.find_element(By.CSS_SELECTOR, ".link-input-shell input").send_keys("https://github.com/sagehou/RegistryFlow/archive/refs/heads/main.tar.gz")
pub.find_element(By.CSS_SELECTOR, ".link-panel button[type='submit']").click()
time.sleep(0.5)
shot(pub, "public-home-light")

pub.execute_script("localStorage.setItem('theme', 'dark')")
pub.refresh()
time.sleep(1)
shot(pub, "public-home-dark")

pub.get("http://127.0.0.1:5500/images")
time.sleep(0.8)
shot(pub, "public-images")

pub.execute_script("localStorage.setItem('theme', 'light')")
pub.get("http://127.0.0.1:5500/search")
time.sleep(0.8)
shot(pub, "public-search")
pub.quit()

mob = make_driver(390, 844)
mob.get("http://127.0.0.1:5500/")
time.sleep(1.2)
shot(mob, "public-home-mobile")
mob.quit()

# Admin
admin = make_driver(1440, 960)
admin.get("http://127.0.0.1:5501/")
WebDriverWait(admin, 10).until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".login-card")))
time.sleep(0.4)
admin.save_screenshot(str(OUT / "admin-login.png"))

pw_input = admin.find_element(By.CSS_SELECTOR, ".pass-field input")
pw_input.send_keys(PW)
admin.find_element(By.CSS_SELECTOR, ".login-card button[type='submit']").click()
WebDriverWait(admin, 10).until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".stat-grid")))
shot(admin, "admin-overview-light")

nav_btns = admin.find_elements(By.CSS_SELECTOR, ".sidebar .nav-btn")
for idx, name in [(1, "modules"), (2, "registries"), (3, "access"), (4, "config"), (6, "settings")]:
    admin.find_elements(By.CSS_SELECTOR, ".sidebar .nav-btn")[idx].click()
    time.sleep(0.6)
    shot(admin, f"admin-{name}")

admin.find_elements(By.CSS_SELECTOR, ".sidebar .nav-btn")[2].click()
time.sleep(0.5)
admin.find_elements(By.CSS_SELECTOR, ".clean-table tbody tr")[0].click()
time.sleep(0.8)
admin.save_screenshot(str(OUT / "admin-reg-modal.png"))
admin.quit()

dark_d = make_driver(1440, 960)
dark_d.execute_cdp_cmd("Network.setCookie", {"name": "rf_session", "value": "none", "domain": "127.0.0.1"})
dark_d.get("http://127.0.0.1:5501/")
WebDriverWait(dark_d, 10).until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".login-card")))
dark_d.find_element(By.CSS_SELECTOR, ".pass-field input").send_keys(PW)
dark_d.find_element(By.CSS_SELECTOR, ".login-card button[type='submit']").click()
WebDriverWait(dark_d, 10).until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".stat-grid")))
dark_d.find_element(By.CSS_SELECTOR, "button[aria-label='切换主题']").click()
time.sleep(0.5)
shot(dark_d, "admin-overview-dark")
dark_d.quit()

print("screenshots complete")
