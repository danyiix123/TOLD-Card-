"""Build the Android app (APK) from the encrypted site in ../docs.

No Gradle: uses the Android SDK build tools directly (javac -> d8 -> aapt2 -> zipalign -> apksigner).
The APK carries only the passphrase-locked payload (same as GitHub Pages), never readable chart data.

  python android/build_apk.py            -> dist/C130-TOLD.apk

First run creates android/release.keystore + android/keystore.properties (both git-ignored).
KEEP THEM: Android only installs an update over the old app if it is signed with the same key.

Environment (defaults found on this PC): ANDROID_SDK (…/AppData/Local/Android/Sdk), JAVA_HOME (Android Studio's jbr).
"""
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SDK = os.environ.get("ANDROID_SDK", os.path.join(os.environ["LOCALAPPDATA"], "Android", "Sdk"))
JAVA_HOME = os.environ.get("JAVA_HOME") or r"C:\Program Files\Android\Android Studio\jbr"
MIN_SDK, TARGET_SDK = 24, 34   # Android 7.0+ ; target 34 keeps the classic (non edge-to-edge) window
PKG = "com.told.c130h"


def tool(name):
    bt = os.path.join(SDK, "build-tools")
    ver = sorted(os.listdir(bt), key=lambda v: [int(x) for x in re.findall(r"\d+", v)])[-1]
    for ext in ("", ".exe", ".bat"):
        p = os.path.join(bt, ver, name + ext)
        if os.path.exists(p): return p
    raise SystemExit(f"build tool not found: {name}")


def platform_jar():
    pl = os.path.join(SDK, "platforms")
    best = sorted((d for d in os.listdir(pl) if os.path.exists(os.path.join(pl, d, "android.jar"))),
                  key=lambda v: [float(x) for x in re.findall(r"[\d.]+", v)])[-1]
    return os.path.join(pl, best, "android.jar")


def run(cmd, **kw):
    env = dict(os.environ, JAVA_HOME=JAVA_HOME, PATH=os.path.join(JAVA_HOME, "bin") + os.pathsep + os.environ["PATH"])
    r = subprocess.run(cmd, env=env, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        print(r.stdout, r.stderr); raise SystemExit(f"failed: {os.path.basename(cmd[0])}")
    return r.stdout


def keystore():
    ks, props = os.path.join(HERE, "release.keystore"), os.path.join(HERE, "keystore.properties")
    if not os.path.exists(ks):
        pw = secrets.token_urlsafe(18)
        run([os.path.join(JAVA_HOME, "bin", "keytool.exe"), "-genkeypair", "-keystore", ks, "-alias", "told", "-keyalg", "RSA",
             "-keysize", "3072", "-validity", "12000", "-dname", "CN=C-130H TOLD", "-storepass", pw, "-keypass", pw])
        open(props, "w").write(f"storePassword={pw}\nkeyAlias=told\n")
        print("created a new signing key: android/release.keystore (+ keystore.properties) - back them up")
    pw = re.search(r"storePassword=(.+)", open(props).read()).group(1).strip()
    return ks, pw


def main():
    docs = os.path.join(ROOT, "docs")
    if not os.path.exists(os.path.join(docs, "payload.bin")):
        raise SystemExit("docs/payload.bin missing: run tools/build_single.py and tools/build_pages.mjs first")
    out = os.path.join(HERE, "build")
    shutil.rmtree(out, ignore_errors=True)
    assets = os.path.join(out, "assets", "www"); os.makedirs(assets)
    # the site, minus the service worker (the app is already offline)
    for f in os.listdir(docs):
        if f in ("sw.js", ".nojekyll"): continue
        shutil.copy(os.path.join(docs, f), assets)
    html = open(os.path.join(assets, "index.html"), encoding="utf-8").read()
    html2 = re.sub(r'if \("serviceWorker" in navigator\) navigator\.serviceWorker\.register\("sw\.js"\)\.catch\(\(\) => \{\}\);', "", html)
    if html2 == html: raise SystemExit("could not remove the service worker registration from index.html")
    open(os.path.join(assets, "index.html"), "w", encoding="utf-8").write(html2)

    jar = platform_jar()
    vcode = int((time.time() - 1.7e9) // 60)                 # increases with every build
    vname = time.strftime("%Y.%m.%d")
    # 1. Java -> .class -> classes.dex
    cls = os.path.join(out, "classes"); os.makedirs(cls)
    srcs = [os.path.join(dp, f) for dp, _, fs in os.walk(os.path.join(HERE, "src")) for f in fs if f.endswith(".java")]
    run([os.path.join(JAVA_HOME, "bin", "javac.exe"), "-source", "11", "-target", "11", "-nowarn", "-Xlint:-options", "-classpath", jar, "-d", cls] + srcs)
    classes = [os.path.join(dp, f) for dp, _, fs in os.walk(cls) for f in fs if f.endswith(".class")]
    dex = os.path.join(out, "dex"); os.makedirs(dex)
    run([tool("d8"), "--release", "--min-api", str(MIN_SDK), "--lib", jar, "--output", dex] + classes)
    # 2. resources + manifest + assets
    flat = os.path.join(out, "res.zip")
    run([tool("aapt2"), "compile", "--dir", os.path.join(HERE, "res"), "-o", flat])
    base = os.path.join(out, "base.apk")
    run([tool("aapt2"), "link", "-o", base, "-I", jar, "--manifest", os.path.join(HERE, "AndroidManifest.xml"),
         "-A", os.path.join(out, "assets"), "--min-sdk-version", str(MIN_SDK), "--target-sdk-version", str(TARGET_SDK),
         "--version-code", str(vcode), "--version-name", vname, "--rename-manifest-package", PKG, flat])
    with zipfile.ZipFile(base, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(os.path.join(dex, "classes.dex"), "classes.dex")
    # 3. align + sign
    aligned = os.path.join(out, "aligned.apk")
    run([tool("zipalign"), "-p", "-f", "4", base, aligned])
    ks, pw = keystore()
    dist = os.path.join(ROOT, "dist"); os.makedirs(dist, exist_ok=True)
    apk = os.path.join(dist, "C130-TOLD.apk")
    run([tool("apksigner"), "sign", "--ks", ks, "--ks-key-alias", "told", "--ks-pass", "pass:" + pw, "--key-pass", "pass:" + pw,
         "--min-sdk-version", str(MIN_SDK), "--out", apk, aligned])
    print(run([tool("apksigner"), "verify", "--print-certs", "--min-sdk-version", str(MIN_SDK), apk]).splitlines()[0])
    print(f"{apk}  {os.path.getsize(apk) / 1e6:.1f} MB  version {vname} ({vcode})  Android {MIN_SDK}+ (7.0 and later)")


if __name__ == "__main__":
    main()
