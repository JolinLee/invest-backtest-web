# 長期投資複利回測實驗室 (Invest Backtest Web)

2010 年至今真實每日收盤數據（標普 500、那斯達克 100、台灣加權指數），支援 **定期定額 (DCA)** 與 **單筆投入 (Lump Sum)** 複利回測。

## 自動化數據更新
本專案內建 GitHub Actions 排程（`.github/workflows/update_market_data.yml`），每個交易日收盤後自動更新 `data/market_data.json` 與 `data/market_data.js`。
