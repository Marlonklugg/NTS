# NTS — Nasdaq Trading System (2-Monitor Edition · Streamlit Cloud Ready)

Self-contained 1:1 2-Monitor Intraday Momentum & Catalyst Scalping Workstation (`React + TypeScript + lightweight-charts` compiled in `frontend/dist/`, served fullscreen by `app.py` on **Streamlit Community Cloud**).

## Deploy to Streamlit Community Cloud (`*.streamlit.app`)
1. Push this repository (`/Users/marlonklug/Desktop/NTS`) to GitHub (`frontend/dist/` is intentionally tracked so Streamlit Cloud needs zero Node build steps).
2. In Streamlit Community Cloud, select your repository, branch `main`, and set **Main file path** to `app.py`.

## Run Locally
```bash
pip install -r requirements.txt
streamlit run app.py
```
