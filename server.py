"""
本地雙軌伺服器：啟動時自動增量同步最新收盤價，並提供靜態網頁與 /api/refresh 端點。
"""
import http.server
import json
import os
import socketserver
import sys
import threading
import webbrowser

sys.stdout.reconfigure(encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(BASE_DIR, 'scripts'))
import update_data

PORT = 8090


class DualTrackHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def do_POST(self):
        if self.path == '/api/refresh':
            try:
                update_data.main()
                with open(update_data.DATA_PATH, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps({
                    'status': 'ok',
                    'updated_at': data.get('updated_at')
                }).encode('utf-8'))
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps({'status': 'error', 'message': str(e)}).encode('utf-8'))
        else:
            self.send_error(404)

    def log_message(self, format, *args):
        # 簡潔輸出
        pass


if __name__ == '__main__':
    print('=== 正在檢查並同步最新市場收盤價 ===')
    try:
        update_data.main()
    except Exception as e:
        print(f'同步提示: {e}，將使用現有快取資料啟動。')

    url = f'http://localhost:{PORT}'
    print(f'\n網站已啟動: {url}')
    print('按 Ctrl+C 可停止伺服器\n')

    threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    with socketserver.TCPServer(('', PORT), DualTrackHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\n已關閉本地伺服器。')
