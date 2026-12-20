package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

func TestValidateTarget(t *testing.T) {
	bad := []string{
		"",
		"https://" + defaultHost + "@evil.example/api/v5/ting/subscribes",
		"https://user:pass@" + defaultHost + "/api/v5/ting/subscribes",
		"https://" + defaultHost + "\\@evil.example/api/v5/ting/subscribes",
		"http://" + defaultHost + "/api/v5/ting/subscribes",
		"https://" + defaultHost + ":8443/api/v5/ting/subscribes",
		"https://" + defaultHost + ".evil.example/api/v5/ting/subscribes",
		"https://127.0.0.1/api/v5/ting/subscribes",
		"https://" + defaultHost + "/not-api/secret",
		"https://" + defaultHost + "/api/../secret",
		"https://" + defaultHost + "/api/%2e%2e/secret",
		"//evil.example/api/v5/ting/subscribes",
		"https://" + defaultHost + "/api/v5/ting/subscribes\r\nX-Inject: 1",
		"https%3A%2F%2F%ZZ",
	}
	for _, tc := range bad {
		if got, ok := validateTarget(tc); ok {
			t.Errorf("expected blocked for %q, got %q", tc, got)
		}
	}

	good := []string{
		"https://" + defaultHost + "/api/v5/ting/subscribecollections",
		"https://" + altHost + "/api/v5/ting/subscribecollections",
		"/api/v5/ting/subscribes",
		url.PathEscape("https://" + defaultHost + "/api/v4/ting/subscribesorder"),
		"https://" + defaultHost + "/api/v3/user/checkin?timezone=8",
	}
	for _, tc := range good {
		if got, ok := validateTarget(tc); !ok || got == "" {
			t.Errorf("expected allowed for %q, got (%q, %v)", tc, got, ok)
		}
	}
}

func TestFormatStartupErrorAndPause(t *testing.T) {
	msg := formatStartupError("127.0.0.1:8788", "8788", errors.New("address already in use"))
	if !strings.Contains(msg, "8788") || !strings.Contains(msg, "PORT=8789") {
		t.Fatalf("unexpected startup error message: %s", msg)
	}

	var out bytes.Buffer
	pauseBeforeExit("windows", strings.NewReader("\n"), &out)
	if !strings.Contains(out.String(), "Enter") {
		t.Fatalf("expected pause prompt on windows, got %q", out.String())
	}

	out.Reset()
	pauseBeforeExit("linux", strings.NewReader(""), &out)
	if out.Len() != 0 {
		t.Fatalf("expected no pause on linux, got %q", out.String())
	}
}

func TestHttpClientDisablesRedirects(t *testing.T) {
	if httpClient.CheckRedirect == nil {
		t.Fatal("expected httpClient.CheckRedirect to be configured")
	}
	if err := httpClient.CheckRedirect(nil, nil); !errors.Is(err, http.ErrUseLastResponse) {
		t.Fatalf("expected http.ErrUseLastResponse, got %v", err)
	}
}

func TestHealthPayloadContract(t *testing.T) {
	raw := fmt.Sprintf(`{"ok":true,"mode":"local","version":"%s","methods":["GET","POST","PUT","DELETE","OPTIONS"],"hosts_count":2}`, relayVersion)
	var payload struct {
		OK         bool     `json:"ok"`
		Mode       string   `json:"mode"`
		Version    string   `json:"version"`
		Methods    []string `json:"methods"`
		HostsCount int      `json:"hosts_count"`
	}
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		t.Fatalf("invalid health JSON: %v", err)
	}
	if !payload.OK || payload.Mode != "local" || payload.Version != "2.2.0" || payload.HostsCount != 2 || len(payload.Methods) != 5 {
		t.Fatalf("unexpected health contract: %+v", payload)
	}
}
