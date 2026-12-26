#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
TERMUX_PREFIX="${TERMUX_PREFIX:-/opt/termux/data/data/com.termux/files/usr}"
# 手机是 arm64，而 /opt/android-sdk 下的 aapt2/zipalign 是 x86_64 二进制。
AAPT2="${AAPT2:-$TERMUX_PREFIX/bin/aapt2}"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="${ZIPALIGN:-/usr/bin/zipalign}"
APKSIGNER="${APKSIGNER:-/usr/bin/apksigner}"

WEB_DIST="${WEB_DIST:-$ROOT/../genius-invokation/packages/web-client/dist}"
OUTPUT="${OUTPUT:-$ROOT/雨酱牌-MD3-2.2.2.apk}"
KEYSTORE="${KEYSTORE:-$ROOT/keys/genius-invokation-ai.keystore}"
STORE_PASS="${STORE_PASS:-gitcg-ai-2026}"
KEY_ALIAS="${KEY_ALIAS:-gitcg-ai}"
KEY_PASS="${KEY_PASS:-$STORE_PASS}"

for tool in "$ANDROID_JAR" "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER"; do
    if [ ! -f "$tool" ]; then
        echo "缺少构建工具: $tool" >&2
        exit 2
    fi
done

if [ ! -f "$WEB_DIST/index.html" ]; then
    echo "找不到网页构建产物: $WEB_DIST/index.html" >&2
    echo "请先运行: pnpm --filter @gi-tcg/web-client build" >&2
    exit 2
fi

rm -rf build
mkdir -p build/gen build/classes build/dex build/assets keys

# 复制网页构建产物；source map 不需要随 APK 分发。
cp -a "$WEB_DIST" build/assets/www
find build/assets/www -type f -name '*.map' -delete
echo "网页产物: $(du -sh build/assets/www | cut -f1)"

# 1. 编译资源
env LD_LIBRARY_PATH="$TERMUX_PREFIX/lib" "$AAPT2" compile --dir res -o build/res.zip
env LD_LIBRARY_PATH="$TERMUX_PREFIX/lib" "$AAPT2" link \
    -o build/app-unsigned.apk \
    -I "$ANDROID_JAR" \
    --manifest AndroidManifest.xml \
    -R build/res.zip \
    --java build/gen \
    -A build/assets \
    --auto-add-overlay

# 2. 编译 Java 代码
javac -source 8 -target 8 -encoding UTF-8 \
    -classpath "$ANDROID_JAR" \
    -d build/classes \
    $(find src build/gen -name '*.java')
jar cf build/classes.jar -C build/classes .

# 3. 生成 DEX 并放入 APK
"$D8" --release --lib "$ANDROID_JAR" --min-api 26 --output build/dex build/classes.jar
python3 - <<'PY'
import zipfile

with zipfile.ZipFile("build/app-unsigned.apk", "a", zipfile.ZIP_DEFLATED) as apk:
    apk.write("build/dex/classes.dex", "classes.dex")
PY

# 4. 对齐、签名
"$ZIPALIGN" -f -p 4 build/app-unsigned.apk build/app-aligned.apk
if [ ! -f "$KEYSTORE" ]; then
    keytool -genkeypair -keystore "$KEYSTORE" -alias "$KEY_ALIAS" \
        -keyalg RSA -keysize 4096 -validity 10000 \
        -storepass "$STORE_PASS" -keypass "$KEY_PASS" \
        -dname "CN=Yujiangpai MD3 Local Build, O=Local Build, C=CN"
fi
"$APKSIGNER" sign \
    --v1-signing-enabled false \
    --v2-signing-enabled true \
    --v3-signing-enabled true \
    --v4-signing-enabled false \
    --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
    --ks-pass "pass:$STORE_PASS" --key-pass "pass:$KEY_PASS" \
    --out "$OUTPUT" build/app-aligned.apk

echo "已生成: $OUTPUT"
ls -lh "$OUTPUT"
sha256sum "$OUTPUT"
