# 北摂周辺の参考地図

[OpenFreeMap](https://openfreemap.org/) / [OpenMapTiles](https://openmaptiles.org/) / [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)

area.js に含まれる抽出・加工データを [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。元データは OpenFreeMap planet 20261214_190122_pt のズーム12、x=3588〜3592、y=1623〜1627 です。

道路、鉄道、水面、緑地、土地利用などを対象範囲で切り抜き、形状を簡略化し、1タイル4096単位のローカル座標で格納しました。baseMap はレイヤーごとの SVG path、demoMap はサンプル用の点と道路上の参考経路です。平面上の交点をつないでおり、一方通行・立体交差・実際の交通規則は反映していません。文字配置や緑地には模式的な表現があります。ナビには使用できません。

## 端末内の法人検索

出典は[国税庁法人番号公表サイト（国税庁）](https://www.houjin-bangou.nta.go.jp/download/zenken/index.html)です。[サイト利用規約](https://www.houjin-bangou.nta.go.jp/riyokiyaku/)に従い、2026年11月30日更新の大阪府の基本3情報ファイルを加工しました。閉鎖等の年月日がある法人と検索対象除外の法人を除き、名称、所在地の市区町村・番地、フリガナを抽出しています。国税庁がこのアプリを作成または推奨しているという意味ではありません。

| ファイル | 範囲 | 件数 |
|---|---|---:|
| north.js | 北摂10市町 | 53,272 |
| osaka.js | 大阪府のその他の地域 | 368,215 |

## 住所と道路

- addresses.js は [Geolonia 住所データ](https://github.com/geolonia/japanese-addresses)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）の大阪府市区町村別ファイルを2026年12月16日に取得し、町丁目名と代表点8,687件を抽出して加工したものです。個別の建物の位置ではありません。
- roads.js と stations.js は [Geofabrik 関西](https://download.geofabrik.de/asia/japan/kansai.html) の OpenStreetMap データ（2026年12月15日 UTC 時点）から東経135.30〜135.73、北緯34.68〜35.10の道路・駅を抽出して加工しました。[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) / [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。本加工データを同じ ODbL 1.0 で提供します。
- 道路には491,155頂点、646,514区間があります。共有頂点と長い区間の中間点を残し、方向、車・徒歩の可否、有料道と高速の区分、仮定の速度を格納しています。制限速度、右左折規制、工事、時間帯別規制などは判定しません。駅名の重複や移転、欠損があるため、必要に応じて緯度経度で指定してください。

## 加工手順

リポジトリ外の作業用ディレクトリに国税庁の大阪府CSV（Unicode）のZIPを osaka.zip として保存し、Geolonia の市区町村一覧 ja.json を cities.json に、大阪府の各市区町村ファイルを市区町村名.json に保存します。道路には Geofabrik の kansai-latest.osm.pbf を kansai.osm.pbf として用意し、Python の osmium パッケージを利用します。次のコマンドをプロジェクトのルートで実行します。

```sh
python3 tools/build_data.py /path/to/public-data directory
python3 tools/build_data.py /path/to/public-data roads
```

更新時はデータ日付と件数も更新してください。圧縮したファイルは gzip + Base64 です。名簿はJSON配列、道路はリトルエンディアンのバイナリで、頂点数と区間数（各4バイト）、頂点の相対経緯度（各2バイト）、区間の両端ID・距離・通行フラグ・速度（4+4+2+1+1バイト）を格納しています。
