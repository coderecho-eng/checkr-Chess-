# Checkr

Checkr, üyelik gerektirmeyen, davet bağlantısıyla oynanan çevrimiçi satranç uygulamasıdır. Hamlelerin yasal olup olmadığı, oyun sonucu ve saat sunucuda doğrulanır. Tench'in varsayılan motoru, satranç aramasını ayrı bir Web Worker'da çalıştırır ve Wasm dosyası indirmeyi gerektirmez.

## Gereksinimler

- Node.js 20 veya üzeri (npm ile birlikte)

## Kurulum ve çalıştırma

Proje kök dizininde (`checkr`) bağımlılıkları kurun ve geliştirme sunucularını başlatın:

```sh
npm install
npm run dev
```

Vite istemcisi `http://localhost:5173`, Socket.IO oyun sunucusu `http://localhost:3000` adresinde çalışır. İki sunucu tek komutla başlatılır; oyun sunucusunun belleğinde tutulan odalar, sunucu yeniden başlatılınca sona erer.

İstemci sunucu adresini `VITE_SERVER_URL` ortam değişkeninden alır. Yerelde varsayılan `http://localhost:3000` kullanılır; Render dağıtımında değişkeni backend servisinin herkese açık HTTPS adresine ayarlayın. `render.yaml` bu servisleri tanımlar.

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

### Tarayıcı motoru ve Render

Tench'in varsayılan motoru [client/src/tench.worker.ts](./client/src/tench.worker.ts) içinde TypeScript ile çalışır: `chess.js` kuralları, Alpha-Beta araması, Quiescence, MVV-LVA ve Piece-Square değerlendirmesi worker bundle'ına dahil edilir. Render Static Site dağıtımında ek `.wasm` varlığı veya runtime sunucu bağlantısı gerekmez.

`render.yaml` backend servisini `https://checkr-server.onrender.com` olarak varsayar. Render servis adı değişirse static site için `VITE_SERVER_URL` değerini backend'in yeni genel URL'sine güncelleyin ve yeniden deploy edin. Sunucu Socket.IO CORS isteklerini `*` kaynağından kabul eder.

`tench-engine` içindeki C++17 motoru bağımsız/UCI motoru ve yerel geliştirme içindir; Web istemcisinin çalışması Emscripten derlemesine bağlı değildir.
