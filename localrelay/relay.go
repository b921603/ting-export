package main

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"runtime"
	"strings"
	"time"
)

const relayVersion = "2.3.0"

var httpClient = &http.Client{
	Timeout: 60 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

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
	if strings.HasPrefix(low, "https%3a%2f%2f") || strings.HasPrefix(low, "https:%2f%2f") || strings.HasPrefix(low, "%2f") {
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

func formatStartupError(addr, port string, err error) string {
	return fmt.Sprintf(
		"\n✗ 本地通道無法啟動（http://%s）：%v\n"+
			"  可能原因：連接埠 %s 已被先前的本地通道或其他程式占用。\n"+
			"  解決方式：\n"+
			"    1. 關閉先前開啟的本地通道視窗後再重開；或\n"+
			"    2. 改用其他連接埠（例：PowerShell 執行 $env:PORT=8789; .\\ting-local-relay-windows-amd64.exe）。\n",
		addr, err, port,
	)
}

func pauseBeforeExit(goos string, in io.Reader, out io.Writer) {
	if goos != "windows" {
		return
	}
	fmt.Fprint(out, "\n按 Enter 鍵關閉視窗…")
	reader := bufio.NewReader(in)
	_, _ = reader.ReadString('\n')
}

func main() {
	for _, arg := range os.Args[1:] {
		if arg == "-v" || arg == "--version" {
			fmt.Println("ting-local-relay v" + relayVersion)
			return
		}
	}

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
		fmt.Fprintf(w, `{"ok":true,"mode":"local","version":"%s","methods":["GET","POST","PUT","DELETE","OPTIONS"],"hosts_count":2}`, relayVersion)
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
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		fmt.Fprint(os.Stderr, formatStartupError(addr, port, err))
		pauseBeforeExit(runtime.GOOS, os.Stdin, os.Stderr)
		os.Exit(1)
	}
	fmt.Println("✓ 本地通道 v" + relayVersion + " 已啟動：http://" + addr)
	fmt.Println("  保持這個視窗開著，回到網頁即可自動偵測本機通道。")
	fmt.Println("  停止：關閉本視窗（或 Ctrl+C）")
	if err := http.Serve(ln, mux); err != nil {
		fmt.Fprint(os.Stderr, formatStartupError(addr, port, err))
		pauseBeforeExit(runtime.GOOS, os.Stdin, os.Stderr)
		os.Exit(1)
	}
}
