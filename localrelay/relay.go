package main

import (
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

func main() {
	port := "8788"
	if v := os.Getenv("PORT"); v != "" {
		port = v
	}
	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"ok":true,"mode":"local"}`)
	})

	mux.HandleFunc("/relay", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "*")
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		target := r.URL.RawQuery
		if strings.HasPrefix(target, "/") {
			target = "https://api.frdic.com" + target
		}
		u, err := url.Parse(target)
		if err != nil || u.Scheme != "https" || u.Host != "api.frdic.com" {
			http.Error(w, "forbidden", 403)
			return
		}
		req, err := http.NewRequestWithContext(r.Context(), r.Method, target, nil)
		if err != nil {
			http.Error(w, "bad request", 400)
			return
		}
		if r.Method == http.MethodPost {
			b, _ := io.ReadAll(r.Body)
			req.Body = io.NopCloser(strings.NewReader(string(b)))
			req.Header.Set("Content-Type", "application/json")
		}
		for _, k := range []string{"Authorization", "EudicTimezone", "EudicUserAgent"} {
			if v := r.Header.Get(k); v != "" {
				req.Header.Set(k, v)
			}
		}
		client := &http.Client{Timeout: 60 * time.Second}
		resp, err := client.Do(req)
		if err != nil {
			http.Error(w, "relay error", 502)
			return
		}
		defer resp.Body.Close()
		ct := resp.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/json"
		}
		w.Header().Set("Content-Type", ct)
		w.WriteHeader(resp.StatusCode)
		io.Copy(w, resp.Body)
	})

	addr := "127.0.0.1:" + port
	fmt.Println("✓ 本地通道已啟動：http://" + addr)
	fmt.Println("  保持這個視窗開著，回到網頁按「登入並匯出」即可。")
	fmt.Println("  停止：關閉本視窗（或 Ctrl+C）")
	log.Fatal(http.ListenAndServe(addr, mux))
}
