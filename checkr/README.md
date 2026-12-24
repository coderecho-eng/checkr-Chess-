# Checkr

Checkr, üyelik gerektirmeyen, davet bağlantısıyla oynanan çevrimiçi satranç uygulamasıdır. Hamlelerin yasal olup olmadığı, oyun sonucu ve saat sunucuda doğrulanır; istemciye FEN, yasal hamle hedefleri ve saat durumu gönderilir. Tench, C++17 ile yazılmış ayrı bir satranç motorudur; tarayıcıda Emscripten WebAssembly ve arka planda bir Web Worker kullanır.

## Gereksinimler

- Node.js 20 veya üzeri (npm ile birlikte)

## Kurulum ve çalıştırma

Proje kök dizininde (`checkr`) bağımlılıkları kurun ve geliştirme sunucularını başlatın:

```sh
npm install
npm run dev
```

Vite istemcisi `http://localhost:5173`, Socket.IO oyun sunucusu `http://localhost:3001` adresinde çalışır. İki sunucu tek komutla başlatılır; oyun sunucusunun belleğinde tutulan odalar, sunucu yeniden başlatılınca sona erer.

Üretim derlemesi için proje kökünde `npm run build`, ardından oyun sunucusunu çalıştırmak için `npm run start --workspace server` komutunu kullanın. İstemci derlemesi `client/dist` dizinine çıkar.

## Özel taşlar

`tasarim` klasöründeki `w`/`b` + taş kodu adlandırması (ör. `wK.webp`) `client/public/pieces` içine kopyalanır. Chessground CSS eşlemesi bu dosyaları beyaz/siyah taş sınıflarında kullanır.

## Tench motoru

### Yerel C++ derlemesi ve test

Proje kökünden:

```sh
cmake -S tench-engine -B tench-engine/build
cmake --build tench-engine/build
ctest --test-dir tench-engine/build --output-on-failure
```

UCI kipinde Linux/macOS’ta `tench-engine/build/tench`, Windows’ta `tench-engine\build\tench.exe` çalıştırıp `uci`, `isready`, `position startpos`, `go depth 4` ve `quit` komutlarını gönderin. `--selftest` başlangıç ve Kiwipete perft’leri ile rok, geçerken alma, terfi, şah-mat ve pat kontrollerini çalıştırır.

### WebAssembly derlemesi

Önce Emscripten SDK’yi kurup etkinleştirin. Windows’ta:

```bat
git clone https://github.com/emscripten-core/emsdk.git C:\emsdk
cd /d C:\emsdk
emsdk.bat install latest
emsdk.bat activate latest
emsdk_env.bat
cd C:\Users\KEREM\Desktop\checkr\tench-engine
build.bat
```

Linux/macOS’ta proje kök dizininden:

```sh
git clone https://github.com/emscripten-core/emsdk.git ../emsdk
cd ../emsdk
./emsdk install latest
./emsdk activate latest
source ./emsdk_env.sh
cd ../checkr/tench-engine
./build.sh
```

Emscripten betikleri `client/public/engine/tench.js` ve `tench.wasm` dosyalarını üretir. Ardından proje kök dizininde:

```sh
cd ..
npm install
npm run dev
```

Wasm dosyaları henüz yoksa tarayıcı otomatik olarak Socket.IO sunucusundaki `chess.js` tabanlı yedek Tench motoruna geçer; C++ Wasm derlemek zorunlu olmadan AI modunda oynayabilirsiniz. C++ motorunu kullanmak için Emscripten betiklerini çalıştırın.
