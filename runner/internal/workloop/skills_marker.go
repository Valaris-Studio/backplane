// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"encoding/json"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// skillsMarkerFileName names the per-root record of which skill directories
// this runner materialized. It sits beside the skill folders, never inside
// one, so a materialized skill stays byte-identical to what was published.
const skillsMarkerFileName = ".backplane-skills.json"

type managedSkill struct {
	Slug        string `json:"slug"`
	Version     int    `json:"version"`
	ContentHash string `json:"content_hash"`
}

type skillsMarker struct {
	Skills []managedSkill `json:"skills"`
}

// readManagedSkills returns the skills the marker under skillsRoot vouches
// for. A missing or unparseable marker vouches for nothing: the root is shared
// with skills people put there by hand, so without proof of ownership the
// runner removes no directory. The next materialization rebuilds the marker.
func readManagedSkills(skillsRoot string) []managedSkill {
	raw, err := os.ReadFile(filepath.Join(skillsRoot, skillsMarkerFileName))
	if err != nil {
		return nil
	}
	var marker skillsMarker
	if err := json.Unmarshal(raw, &marker); err != nil {
		return nil
	}
	return marker.Skills
}

// writeManagedSkills replaces the marker, deleting it once nothing is managed
// so an emptied skills root can be pruned. The replacement is a rename over
// the old file: a runner killed mid-write must not leave a truncated marker,
// which would vouch for nothing and orphan every managed skill for good.
func writeManagedSkills(skillsRoot string, managed []managedSkill) error {
	markerPath := filepath.Join(skillsRoot, skillsMarkerFileName)
	if len(managed) == 0 {
		if err := os.Remove(markerPath); err != nil && !os.IsNotExist(err) {
			return err
		}
		return nil
	}
	raw, err := json.MarshalIndent(skillsMarker{Skills: managed}, "", "  ")
	if err != nil {
		return err
	}
	staged, err := os.CreateTemp(skillsRoot, skillsMarkerFileName+".tmp-")
	if err != nil {
		return err
	}
	defer os.Remove(staged.Name()) // no-op once the rename has moved it away
	if _, err := staged.Write(raw); err != nil {
		staged.Close()
		return err
	}
	if err := staged.Close(); err != nil {
		return err
	}
	if err := os.Chmod(staged.Name(), skillFileMode); err != nil {
		return err
	}
	return os.Rename(staged.Name(), markerPath)
}

// recordManagedSkills marks skills as materialized by this runner. This is
// also how a directory written by a runner that predates the marker gets
// adopted.
func recordManagedSkills(skillsRoot string, skills []valaris.AssignmentSkill) error {
	if len(skills) == 0 {
		return nil
	}
	managed := slices.DeleteFunc(readManagedSkills(skillsRoot), func(recorded managedSkill) bool {
		return slices.ContainsFunc(skills, func(skill valaris.AssignmentSkill) bool { return skill.Slug == recorded.Slug })
	})
	for _, skill := range skills {
		managed = append(managed, managedSkill{Slug: skill.Slug, Version: skill.Version, ContentHash: skill.ContentHash})
	}
	return writeManagedSkills(skillsRoot, managed)
}

// removeManagedSkillsExcept removes every managed skill under
// workDir/skillsRelDir whose slug is not in effective. Directories the marker
// does not list are never touched.
func removeManagedSkillsExcept(workDir, skillsRelDir string, effective []valaris.AssignmentSkill) {
	var leaving []string
	for _, recorded := range readManagedSkills(filepath.Join(workDir, skillsRelDir)) {
		if !slices.ContainsFunc(effective, func(skill valaris.AssignmentSkill) bool { return skill.Slug == recorded.Slug }) {
			leaving = append(leaving, recorded.Slug)
		}
	}
	removeManagedSkills(workDir, skillsRelDir, leaving)
}

// clearRetiredSkillsRoots removes what this runner materialized under skills
// roots the provider used under another setting. Unmarked directories there
// stay: nothing proves the runner wrote them.
func clearRetiredSkillsRoots(provider llm.Provider, workDir string) {
	switcher, ok := provider.(llm.SkillsRootSwitcher)
	if !ok {
		return
	}
	for _, retiredRelDir := range switcher.RetiredSkillsRelDirs() {
		removeManagedSkillsExcept(workDir, retiredRelDir, nil)
	}
}

// removeManagedSkills deletes the directories of slugs where
// mayRemoveManagedSkill allows it, then drops from the marker every one of
// them that is no longer a skill directory. A directory that stays
// (git-tracked, or the removal failed) keeps its entry, so a later pass can
// still account for it.
func removeManagedSkills(workDir, skillsRelDir string, slugs []string) {
	// Checked before the marker is touched: the working dir is writable by the
	// agent session, and a symlink planted at the root or above it would point
	// both the deletes and the marker rewrite somewhere else.
	if len(slugs) == 0 || !isRealDirBelow(workDir, skillsRelDir) {
		return
	}
	skillsRoot := filepath.Join(workDir, skillsRelDir)
	for _, slug := range slugs {
		if !mayRemoveManagedSkill(workDir, skillsRelDir, slug) {
			continue
		}
		dir := filepath.Join(skillsRoot, slug)
		slog.Info("skills: removing managed skill", "dir", dir)
		if err := os.RemoveAll(dir); err != nil {
			slog.Warn("skills: failed to remove managed skill — will retry", "dir", dir, "error", err)
		}
	}

	managed := readManagedSkills(skillsRoot)
	remaining := slices.DeleteFunc(slices.Clone(managed), func(recorded managedSkill) bool {
		return slices.Contains(slugs, recorded.Slug) && !isSkillDir(workDir, skillsRelDir, recorded.Slug)
	})
	if len(remaining) == len(managed) {
		return
	}
	if err := writeManagedSkills(skillsRoot, remaining); err != nil {
		slog.Warn("skills: failed to update the skills marker", "root", skillsRoot, "error", err)
	}
}

// mayRemoveManagedSkill is the one answer to "may the runner delete this
// skill directory". The marker is a plain file an agent session can rewrite,
// so its word alone is never enough: the slug must name a real directory
// directly under a real skills root, and git must not track anything in it —
// once a skill directory is committed it is project content, and deleting it
// would ship the deletion with the next `git add -A`.
func mayRemoveManagedSkill(workDir, skillsRelDir, slug string) bool {
	if !isSkillDir(workDir, skillsRelDir, slug) {
		return false
	}
	tracked, err := hasTrackedFiles(workDir, filepath.Join(skillsRelDir, slug))
	return err == nil && !tracked
}

func isSkillDir(workDir, skillsRelDir, slug string) bool {
	return validateSkillSlug(slug) == nil && isRealDirBelow(workDir, filepath.Join(skillsRelDir, slug))
}

// isRealDirBelow reports whether every path segment from base down to rel is
// a directory and none is a symlink.
func isRealDirBelow(base, rel string) bool {
	dir := base
	for _, segment := range strings.Split(filepath.ToSlash(rel), "/") {
		dir = filepath.Join(dir, segment)
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
			return false
		}
	}
	return true
}
