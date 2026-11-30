// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package valaris

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

type countingTransport struct {
	requests atomic.Int32
	next     http.RoundTripper
}

func (c *countingTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	c.requests.Add(1)
	return c.next.RoundTrip(request)
}

func TestNewClientWithHTTP_UsesTheGivenClient(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "Bearer vlr_given_client" {
			t.Errorf("Authorization = %q", got)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id": "aaaaaaaa-0000-4000-8000-00000000005e", "email": "a@example.test", "name": "a"}`))
	}))
	defer server.Close()

	transport := &countingTransport{next: http.DefaultTransport}
	given := &http.Client{Transport: transport, Timeout: 3 * time.Second}
	client := NewClientWithHTTP(server.URL, "vlr_given_client", given)
	if client.httpClient != given {
		t.Fatal("NewClientWithHTTP did not keep the HTTP client it was given")
	}
	user, err := client.GetMe(context.Background())
	if err != nil || user.ID != "aaaaaaaa-0000-4000-8000-00000000005e" {
		t.Fatalf("GetMe = %+v, %v", user, err)
	}
	if got := transport.requests.Load(); got != 1 {
		t.Errorf("the given client's transport saw %d requests, want 1", got)
	}
}

func TestNewClientWithHTTP_HonoursTheGivenRedirectPolicy(t *testing.T) {
	var followed atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		followed.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id": "x"}`))
	}))
	defer target.Close()
	redirecting := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+r.URL.Path, http.StatusTemporaryRedirect)
	}))
	defer redirecting.Close()

	noRedirect := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	client := NewClientWithHTTP(redirecting.URL, "vlr_given_client", noRedirect)
	if _, err := client.GetMe(context.Background()); err == nil {
		t.Error("a 307 was not an error although the given client follows no redirect")
	}
	// A heartbeat is only sent for a key with an agent behind it.
	client.Agent = &AgentConfig{ID: "aaaaaaaa-0000-4000-8000-00000000a9e1", Name: "before"}
	if err := client.Heartbeat(context.Background()); err == nil {
		t.Error("a redirected heartbeat was not an error")
	}
	if client.Agent == nil || client.Agent.Name != "before" {
		t.Errorf("a redirected heartbeat replaced the agent config: %+v", client.Agent)
	}
	if got := followed.Load(); got != 0 {
		t.Errorf("the redirect target saw %d requests", got)
	}
}

func TestNewClient_KeepsItsDefaultTimeout(t *testing.T) {
	client := NewClient("https://backplane.example.test", "vlr_default_client")
	if client.httpClient == nil || client.httpClient.Timeout != 15*time.Second {
		t.Fatalf("NewClient's HTTP client = %+v, want a 15 s timeout", client.httpClient)
	}
	if client.httpClient.CheckRedirect != nil {
		t.Error("NewClient changed the default redirect policy")
	}
	if client.httpClient == http.DefaultClient {
		t.Error("NewClient shares http.DefaultClient")
	}
}
