# 모바일 스토어 다운로드 수 자동 집계 설정

홈페이지(`https://ieumoffice.com`)와 README 배지의 누적 다운로드 수에 iOS(App Store)와 Android(Google Play) 최초 설치 수를 함께 집계하는 방법이다.

집계는 앱 안으로 통계를 보내지 않고(`PRIVACY.md`), GitHub Actions `Growth`(`.github/workflows/growth.yml`)가 공식 스토어 리포트를 주기적으로 읽어 `docs/tracking/mobile-store-daily.json`과 `docs/tracking/growth-latest.json`에 기록한다.

- **iOS 기준**: App Store Connect Sales Reports (`DAILY SUMMARY SALES`)에서 `Apple Identifier`가 `6840882729`이고 `Product Type Identifier`가 `1`, `1F`, `1T`(최초 다운로드)인 행의 `Units` 합계. 재다운로드(`3`, `3F`)와 업데이트(`7`, `7F`, `7T`)는 뺀다.
- **Android 기준**: Google Play Console GCS 통계 버킷(`stats/installs/installs_com.ieumoffice.mobile_<YYYYMM>_overview.csv`)의 `Daily User Installs`(최초 고유 사용자 설치) 합계.
- 시크릿이 아직 없거나 스토어 API가 일시 실패해도 `npm run growth`는 멈추지 않고 기존에 기록된 일별 수치를 그대로 유지한다.

## 1. iOS (App Store Connect)

TestFlight 올리기에 쓰는 기존 키(`APP_STORE_CONNECT_*`)는 **앱 관리** 역할이라 판매 보고서 API(`GET /v1/salesReports`)에서 `403`이 날 수 있다. **판매 및 보고서(Sales and Reports)** 권한의 팀 키를 따로 만들어 등록하는 것을 권장한다.

1. [App Store Connect](https://appstoreconnect.apple.com) → **결제 및 재무 보고서** 화면 왼쪽 위에서 **판매자 번호(Vendor Number, 숫자)**를 확인한다.
2. **사용자 및 액세스** → **통합** → **App Store Connect API** → **팀 키**에서 새 키를 만들고 역할을 **판매 및 보고서**로 고른다.
3. 저장소(`pblsketch/ieumoffice`) GitHub Secrets에 아래 네 값을 등록한다.

| Secret 이름                         | 값                            |
| ----------------------------------- | ----------------------------- |
| `APP_STORE_CONNECT_VENDOR_NUMBER`   | 판매자 번호(숫자)             |
| `APP_STORE_CONNECT_STATS_KEY_ID`    | 판매 및 보고서 키의 Key ID    |
| `APP_STORE_CONNECT_STATS_ISSUER_ID` | 팀 키 목록 위의 Issuer ID     |
| `APP_STORE_CONNECT_STATS_KEY_P8`    | 내려받은 `.p8` 파일의 글 전체 |

_(기존 `APP_STORE_CONNECT_KEY_ID` 키에 이미 판매 및 보고서·재무·관리자 권한이 있으면 `APP_STORE_CONNECT_VENDOR_NUMBER`만 넣어도 동작한다.)_

## 2. Android (Google Play Console)

정식 출시 후 Google Play Console이 매일 만드는 통계 버킷을 연결한다. 수치가 0인 동안에는 홈페이지에서 Android 항목이 자동으로 숨겨져 있다가, 정식 출시 후 수치가 집계되면 자동으로 나타난다.

1. [Google Play Console](https://play.google.com/console) → **보고서 다운로드** → **통계**에서 **Cloud Storage URI 복사**를 눌러 버킷 이름(`pubsite_prod_rev_...`)을 확인한다.
2. Google Cloud에서 서비스 계정을 만들고 JSON 키를 발급한다.
3. Play Console → **사용자 및 권한** → **새 사용자 초대**에 서비스 계정 이메일을 넣고, **앱 정보 보기 및 대량 보고서 다운로드(읽기 전용)** 권한을 부여한다.
4. 저장소(`pblsketch/ieumoffice`) GitHub Secrets에 아래 두 값을 등록한다.

| Secret 이름                              | 값                                                     |
| ---------------------------------------- | ------------------------------------------------------ |
| `GOOGLE_PLAY_STATS_BUCKET`               | `pubsite_prod_rev_...` (앞의 `gs://` 없이 버킷 이름만) |
| `GOOGLE_PLAY_STATS_SERVICE_ACCOUNT_JSON` | 서비스 계정 JSON 키 전문                               |

_(기존 `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` 서비스 계정에 보고서 읽기 권한을 함께 부여했다면 `GOOGLE_PLAY_STATS_BUCKET`만 넣어도 동작한다.)_
