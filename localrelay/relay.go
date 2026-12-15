package main

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"
)

var httpClient = &http.Client{Timeout: 60 * time.Second}

func b64(s string) string {
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return ""
	}
	return string(b)
}

var (
	defaultHost = b64("YXBpLmZyZGljLmNvbQ==")
	altHost     = b64("YXBpLmVzZGljdC5jbg==")
	hdrAuth     = b64("QXV0aG9yaXphdGlvbg==")
	hdrTz       = b64("RXVkaWNUaW1lem9uZQ==")
	hdrUa       = b64("RXVkaWNVc2VyQWdlbnQ=")
	allowHdrs   = strings.Join([]string{"Content-Type", hdrAuth, hdrTz, hdrUa}, ", ")
	allowMeths  = "GET, POST, PUT, DELETE, OPTIONS"
)

func setCORS(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", allowMeths)
	w.Header().Set("Access-Control-Allow-Headers", allowHdrs)
	w.Header().Set("Access-Control-Max-Age", "86400")
}

func validateTarget(rawQuery string) (string, bool) {
	cand := strings.TrimSpace(rawQuery)
	if cand == "" {
		return "", false
	}
	low := strings.ToLower(cand)
	if strings.HasPrefix(low, "https%3a%2f%2f") || strings.HasPrefix(low, "%2f") {
		decoded, err := url.PathUnescape(cand)
		if err != nil {
			return "", false
		}
		cand = decoded
	}
	if strings.ContainsAny(cand, "\r\n\t\\") {
		return "", false
	}
	if strings.HasPrefix(cand, "/") {
		if strings.HasPrefix(cand, "//") {
			return "", false
		}
		cand = "https://" + defaultHost + cand
	}
	u, err := url.Parse(cand)
	if err != nil {
		return "", false
	}
	if u.Scheme != "https" || u.Opaque != "" || u.User != nil || u.Port() != "" {
		return "", false
	}
	host := strings.ToLower(u.Hostname())
	if host != defaultHost && host != altHost {
		return "", false
	}
	if strings.ToLower(u.Host) != host {
		return "", false
	}
	lowEsc := strings.ToLower(u.EscapedPath())
	if strings.Contains(lowEsc, "%2e") || strings.Contains(u.Path, "..") {
		return "", false
	}
	cleanPath := path.Clean(u.Path)
	if !strings.HasPrefix(cleanPath, "/api/") {
		return "", false
	}
	canonical := "https://" + host + u.EscapedPath()
	if u.RawQuery != "" {
		canonical += "?" + u.RawQuery
	}
	return canonical, true
}

func methodAllowed(m string) bool {
	switch m {
	case http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodOptions:
		return true
	default:
		return false
	}
}

func main() {
	port := "8788"
	if v := os.Getenv("PORT"); v != "" {
		port = v
	}
	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		setCORS(w)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"ok":true,"mode":"local"}`)
	})

	mux.HandleFunc("/relay", func(w http.ResponseWriter, r *http.Request) {
		setCORS(w)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if !methodAllowed(r.Method) {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		target, ok := validateTarget(r.URL.RawQuery)
		if !ok {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}

		var bodyReader io.Reader
		hasBody := false
		if r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodDelete {
			limited := io.LimitReader(r.Body, 2*1024*1024+1)
			b, err := io.ReadAll(limited)
			if err != nil {
				http.Error(w, "bad request", http.StatusBadRequest)
				return
			}
			if len(b) > 2*1024*1024 {
				http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
				return
			}
			if len(b) > 0 {
				bodyReader = bytes.NewReader(b)
				hasBody = true
			}
		}

		req, err := http.NewRequestWithContext(r.Context(), r.Method, target, bodyReader)
		if err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if hasBody {
			ct := r.Header.Get("Content-Type")
			if ct == "" {
				ct = "application/json"
			}
			req.Header.Set("Content-Type", ct)
		}
		if v := r.Header.Get(hdrAuth); v != "" {
			req.Header.Set(hdrAuth, v)
		}
		if v := r.Header.Get(hdrTz); v != "" {
			req.Header.Set(hdrTz, v)
		} else {
			req.Header.Set(hdrTz, "8")
		}
		if v := r.Header.Get(hdrUa); v != "" {
			req.Header.Set(hdrUa, v)
		}

		resp, err := httpClient.Do(req)
		if err != nil {
			http.Error(w, "relay error", http.StatusBadGateway)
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
	fmt.Println("  保持這個視窗開著，回到網頁即可自動偵測本機通道。")
	fmt.Println("  停止：關閉本視窗（或 Ctrl+C）")
	log.Fatal(http.ListenAndServe(addr, mux))
}
