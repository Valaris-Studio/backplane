// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"errors"
	"testing"

	"github.com/Valaris-Studio/backplane/companion/internal/policy"
)

type policyInFlight struct {
	API
	beforeReturn func()
}

func (c policyInFlight) Policy(ctx context.Context) (policy.Policy, error) {
	p, err := c.API.Policy(ctx)
	c.beforeReturn()
	return p, err
}

func (c policyInFlight) ResolveMapping(ctx context.Context, repoURL string) (policy.Mapping, error) {
	m, err := c.API.ResolveMapping(ctx, repoURL)
	c.beforeReturn()
	return m, err
}

func TestOlderNetworkResponseCannotOverwriteNewPause(t *testing.T) {
	for _, op := range []string{"refresh", "resolve"} {
		t.Run(op, func(t *testing.T) {
			f := newFixture(t)
			f.server.Lock()
			f.server.Policy.Mappings = nil
			f.server.Policy.RepoCatalog = []policy.CatalogRepo{{WorkspaceID: "w", BoardID: "b", RepoURLNormalized: "github.com/acme/app"}}
			f.server.Resolvable["github.com/acme/app"] = policy.Mapping{ID: "auto-1", WorkspaceID: "w", Enabled: true, ContentLevel: "standard"}
			f.server.Unlock()
			ctx := context.Background()
			f.daemon.refreshPolicy(ctx)
			paused := false
			f.daemon.config.Client = policyInFlight{f.daemon.config.Client, func() {
				current, err := policy.Load(f.layout.Policy())
				if err != nil {
					t.Fatal(err)
				}
				current.Policy.Installation.Paused = true
				if err := policy.Save(f.layout.Policy(), current); err != nil {
					t.Fatal(err)
				}
				paused = true
			}}
			if op == "refresh" {
				f.daemon.refreshPolicy(ctx)
			} else {
				decision, err := f.daemon.decide(ctx, "claude_code", f.repo)
				if decision.InScope || err != nil && !errors.Is(err, errStopDrain) {
					t.Errorf("accepted mapping after pause or unexpected error: %v %v", decision.InScope, err)
				}
			}
			saved, err := policy.Load(f.layout.Policy())
			if !paused || err != nil || !saved.Policy.Installation.Paused {
				t.Fatalf("stale %s response erased pause: %v", op, err)
			}
		})
	}
}
