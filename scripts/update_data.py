"""
市場歷史收盤價爬蟲與增量更新腳本
支援標的：
  - ^GSPC (標普 500)
  - ^NDX  (那斯達克 100)
  - ^TWII (台灣加權指數)
僅使用 Python 標準函式庫，方便在 GitHub Actions 與本機零依賴執行。
"""
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta

sys.stdout.reconfigure(encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(BASE_DIR, 'data', 'market_data.json')
JS_DATA_PATH = os.path.join(BASE_DIR, 'data', 'market_data.js')

INDICES_CONFIG = {
    'SP500': {
        'symbol': '^GSPC',
        'name': '標普 500',
        'full_name': 'S&P 500 指數',
        'currency': 'USD'
    },
    'NDX': {
        'symbol': '^NDX',
        'name': '那斯達克 100',
        'full_name': 'Nasdaq 100 指數',
        'currency': 'USD'
    },
    'TWII': {
        'symbol': '^TWII',
        'name': '台灣加權指數',
        'full_name': '台灣發行量加權股價指數',
        'currency': 'TWD'
    }
}

START_TIMESTAMP = int(datetime(2010, 1, 1, tzinfo=timezone.utc).timestamp())


def fetch_yahoo_history(symbol: str, period1: int, period2: int) -> list:
    """從 Yahoo Finance v8 chart API 取得每日收盤價 [YYYY-MM-DD, close]"""
    encoded_sym = urllib.parse.quote(symbol)
    url = (
        f'https://query1.finance.yahoo.com/v8/finance/chart/{encoded_sym}'
        f'?period1={period1}&period2={period2}&interval=1d'
    )
    payload = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                payload = json.loads(resp.read().decode('utf-8'))
            break
        except Exception as e:
            if attempt == 2:
                raise e

    result = payload['chart']['result'][0]
    timestamps = result.get('timestamp', [])
    closes = result['indicators']['quote'][0].get('close', [])

    # 依標的所在時區校正交易日期 (美股用 UTC-5, 台股用 UTC+8)
    tz_offset = timedelta(hours=8) if symbol == '^TWII' else timedelta(hours=-5)
    target_tz = timezone(tz_offset)

    records = {}
    for ts, close in zip(timestamps, closes):
        if close is not None and close > 0:
            dt_str = datetime.fromtimestamp(ts, tz=target_tz).strftime('%Y-%m-%d')
            if dt_str >= '2010-01-01':
                records[dt_str] = round(float(close), 2)

    return [[dt, val] for dt, val in sorted(records.items())]


def main():
    os.makedirs(os.path.dirname(DATA_PATH), exist_ok=True)

    existing_data = {}
    if os.path.exists(DATA_PATH):
        try:
            with open(DATA_PATH, 'r', encoding='utf-8') as f:
                existing_data = json.load(f)
        except Exception:
            existing_data = {}

    now_ts = int(datetime.now(timezone.utc).timestamp()) + 86400
    taipei_now = datetime.now(timezone(timedelta(hours=8))).strftime('%Y-%m-%d %H:%M')

    output = {
        'updated_at': taipei_now,
        'indices': {}
    }

    existing_indices = existing_data.get('indices', {})

    for key, cfg in INDICES_CONFIG.items():
        symbol = cfg['symbol']
        prev_rows = existing_indices.get(key, {}).get('data', [])

        if prev_rows and len(prev_rows) > 100 and prev_rows[0][0] <= '2010-01-10':
            # 增量更新：從最後一筆的前 14 天開始抓，確保修正與補齊無誤
            last_date_str = prev_rows[-1][0]
            last_dt = datetime.strptime(last_date_str, '%Y-%m-%d').replace(tzinfo=timezone.utc)
            fetch_start = int((last_dt - timedelta(days=14)).timestamp())
            mode = '增量更新'
        else:
            fetch_start = START_TIMESTAMP
            mode = '全量抓取 (2010至今)'

        print(f'[{key}] ({symbol}) {mode}中...')
        try:
            new_rows = fetch_yahoo_history(symbol, fetch_start, now_ts)
            merged = {row[0]: row[1] for row in prev_rows}
            for row in new_rows:
                merged[row[0]] = row[1]
            final_rows = [[dt, val] for dt, val in sorted(merged.items())]
        except Exception as e:
            print(f'[{key}] 抓取失敗，沿用舊快取: {e}')
            final_rows = prev_rows

        latest_date = final_rows[-1][0] if final_rows else 'N/A'
        latest_price = final_rows[-1][1] if final_rows else 0
        print(f'  -> 完成！共 {len(final_rows)} 筆交易日，最新：{latest_date} ({latest_price})')

        output['indices'][key] = {
            'symbol': symbol,
            'name': cfg['name'],
            'full_name': cfg['full_name'],
            'currency': cfg['currency'],
            'latest_date': latest_date,
            'latest_price': latest_price,
            'data': final_rows
        }

    with open(DATA_PATH, 'w', encoding='utf-8') as f:
        json.dump(output, f, ensure_ascii=False, separators=(',', ':'))

    with open(JS_DATA_PATH, 'w', encoding='utf-8') as f:
        f.write('window.__MARKET_DATA__ = ')
        json.dump(output, f, ensure_ascii=False, separators=(',', ':'))
        f.write(';\n')

    size_kb = os.path.getsize(DATA_PATH) / 1024
    print(f'\n已儲存至 {DATA_PATH} 與 {JS_DATA_PATH} (檔案大小: {size_kb:.1f} KB)')


if __name__ == '__main__':
    main()
