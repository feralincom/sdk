<!-- GENERATED: scripts/sdk-dry-run/docs.mjs (elle düzenlemeyin; sdks/capabilities.yaml ve SDK README'sinden üretilir) -->

# FastAPI: kurulum ve durum

> Bu belge `sdks/capabilities.yaml` ve `sdks/python-fastapi/README.md` dosyalarından üretilir. Durumlar yalnız gerçekten koşulmuş testlere dayanır; `PASS` yerel kanıttır, registry yayını ve Super Admin kanıtı ayrı halkalardır.

## Özet

| Alan | Değer |
|---|---|
| Dil | Python |
| Paket | `feralin-fastapi` |
| Sürüm | 0.1.1 |
| Yaşam döngüsü | REGISTRY_VERIFIED |
| Kaynak dizin | `sdks/python-fastapi` |
| Registry | PyPI: **PUBLISHED** (sonraki adım: PyPI hesabı ve 2FA; pypi- önekli API anahtarı (twine, TWINE_PASSWORD) ya da pending trusted publisher; feralin çekirdeği önce yayınlanır) |
| Derleme | `python -m build sdks/python-fastapi` |
| Test | `node scripts/sdk-dry-run/python-adapter.mjs sdks/python-fastapi fastapi httpx` |

## Kurulum

```bash
pip install ./sdks/python ./sdks/python-fastapi fastapi
```

## İlk kullanım

```python
from fastapi import Depends, FastAPI, Request
from feralin import Consent
from feralin_fastapi import FeralinMiddleware, RequestFeralin, get_feralin

def izin(request: Request) -> Consent:
    return Consent(analytics=request.cookies.get("izin") == "evet")

app = FastAPI()
app.add_middleware(
    FeralinMiddleware,
    project_key=os.environ["FERALIN_PROJECT_KEY"],  # yalnız pk_ anahtarı
    collect_url="https://collect.example.com",
    resolve_consent=izin,
)

@app.post("/siparis")
async def siparis(feralin: RequestFeralin = Depends(get_feralin)):
    feralin.track("order_completed", {"order_id": "ord_1"})
```

## Yetenekler

| Yetenek | Durum |
|---|---|
| event | SUPPORTED |
| batch | PARTIAL (bellek içi kuyruk, kalıcı değil) |
| consent | SUPPORTED (istemci düzeyinde) |
| identity | SUPPORTED (identify çağrı başına ve varsayılan, açık izinli e-posta/telefon özeti (fr_user_data; yalnız reklam ölçümü izniyle, düz değer kuyruğa girmez; Web ve Node ile ortak vektörler) feralin 0.2.0 sürümünde, yayında ve yalnız birim testli, group → fr_group, set_user_properties → fr_user_properties, set_global_properties/clear_global_properties; istemcide anahtar, değer ve kişisel veri süzgeci; toplayıcı yalnız projenin izin listesindeki anahtarları saklar ve ClickHouse kimlik projeksiyonuna yazar; birim testli ve gerçek collect e2e ile sınandı) |
| attribution | N/A |
| deeplink | N/A |
| revenue | PARTIAL (trackRevenue → feralin_purchase istemci beyanı; verified yalnız sunucuda, makbuz doğrulayıcı BLOCKED_EXTERNAL) |
| error | PARTIAL (captureError → fr_error, Android ErrorEvent ile aynı gövde: temizlenmiş mesaj, parmak izi, en çok 5 konum; sınır ve örnekleme; pytest testli, sembolleştirme yok) |
| replay | N/A |
| tracing | PLANNED |

## Doğrulama zinciri

| Halka | Durum | Not |
|---|---|---|
| source | PASS |  |
| build | PASS | Wheel run.mjs hedefinde kopyadan üretildi. |
| test | PASS | unittest 14/14; FastAPI 0.162, Starlette 1.10. |
| registry | PASS | PyPI'de yayımlandı: feralin-fastapi==0.1.1 (3 Aralık 2026, git c6f4fa78, twine; wheel ve sdist; önceki 0.1.0 19 Kasım 2026). Geri okuma: pypi.org JSON API iki dosyanın sha256 özeti yerel paketle aynı. Registry paketiyle uçtan uca (FERALIN_E2E_FROM_REGISTRY=1, boş venv, yalnız pypi.org; Windows, Python 3.13): gerçek toplayıcı, 5 olay ClickHouse'ta tam bir kez, yanlış anahtar 401. |
| clean_install | PASS | Çekirdek ve bağdaştırıcı wheel'leri temiz sanal ortama kuruldu; çerçeve PyPI'dan indi. |
| event_receipt | PASS | scripts/sdk-e2e/run.mjs python-fastapi: TestClient, gerçek ASGI zinciri, gerçek toplayıcı. Gerçek uvicorn süreci NOT_RUN. |
| documentation | PASS | docs/sdk/python-fastapi.md: kurulum ve kullanım kod blokları README'den, yetenek ve zincir durumu yetenek dosyasından üretilir (scripts/sdk-dry-run/docs.mjs); registry yayını ve Super Admin kanıtı ayrı halkadır. |
| super_admin_proof | NOT_STARTED |  |
