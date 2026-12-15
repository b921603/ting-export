package main

import (
	"net/url"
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
