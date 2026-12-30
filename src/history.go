package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"time"
)

var (
	errRestart  = errors.New("listener change requires restart")
	errInvalid  = errors.New("invalid configuration")
	errConflict = errors.New("configuration file changed externally")
	errHistory  = errors.New("invalid history entry")
)

const historyLimit = 10

type historyStore struct{ dir string }

func enableHistory(m *manager) error {
	fi, err := os.Lstat(m.path)
	if err != nil || !fi.Mode().IsRegular() {
		return errors.New("managed mode requires a regular configuration file")
	}
	dir := filepath.Join(filepath.Dir(m.path), "history")
	if err = os.Mkdir(dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	fi, err = os.Lstat(dir)
	if err != nil || !fi.IsDir() || fi.Mode().Perm()&0077 != 0 {
		return errors.New("history must be a private directory (0700)")
	}
	m.history = &historyStore{dir}
	return nil
}

// Only our own snapshot files participate in listing, selection and retention.
var snapshotName = regexp.MustCompile(`^([0-9]{8}T[0-9]{6}\.[0-9]{9}Z)-(file|api|rollback)-([a-zA-Z0-9]+)-([a-f0-9]{64})\.toml$`)

type historyItem struct {
	ID       string `json:"id"`
	Archived string `json:"archived"`
	Source   string `json:"source"`
}

func (h *historyStore) list() ([]historyItem, error) {
	entries, err := os.ReadDir(h.dir)
	if err != nil {
		return nil, err
	}
	out := []historyItem{}
	for _, entry := range entries {
		parts := snapshotName.FindStringSubmatch(entry.Name())
		if parts == nil || !entry.Type().IsRegular() {
			continue
		}
		ts, err := time.Parse("20060102T150405.000000000Z", parts[1])
		if err != nil {
			continue
		}
		out = append(out, historyItem{entry.Name(), ts.Format(time.RFC3339Nano), parts[2]})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID > out[j].ID })
	return out, nil
}

func (h *historyStore) read(id string) ([]byte, error) {
	parts := snapshotName.FindStringSubmatch(id)
	if parts == nil {
		return nil, errHistory
	}
	path := filepath.Join(h.dir, id)
	fi, err := os.Lstat(path)
	if err != nil || !fi.Mode().IsRegular() {
		return nil, errHistory
	}
	data, err := os.ReadFile(path)
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(data)) != parts[4] {
		return nil, errHistory
	}
	return data, nil
}

func (h *historyStore) prune() {
	items, err := h.list()
	if err != nil {
		log.Printf("history retention: %v", err)
		return
	}
	for i, it := range items {
		if i >= historyLimit {
			if err := os.Remove(filepath.Join(h.dir, it.ID)); err != nil {
				log.Printf("history retention: %v", err)
			}
		}
	}
}

func unchanged(path string, expected []byte) bool {
	fi, err := os.Lstat(path)
	if err != nil || !fi.Mode().IsRegular() {
		return false
	}
	disk, err := os.ReadFile(path)
	return err == nil && bytes.Equal(disk, expected)
}

// Stage the complete file on the same filesystem. Rename is the commit point.
func replaceFile(path string, data, expected []byte) error {
	dir := filepath.Dir(path)
	f, err := os.CreateTemp(dir, ".registryflow-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if expected != nil && !unchanged(path, expected) {
		return errConflict
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	if d, openErr := os.Open(dir); openErr == nil {
		if syncErr := d.Sync(); syncErr != nil {
			log.Printf("directory sync: %v", syncErr)
		}
		d.Close()
	}
	return nil
}

// Archive the previous valid bytes. An external edit is already on disk.
func (m *manager) persist(data []byte, source string) error {
	fi, err := os.Lstat(m.history.dir)
	if err != nil || !fi.IsDir() || fi.Mode().Perm()&0077 != 0 {
		return errors.New("invalid history directory")
	}
	id := fmt.Sprintf("%s-%s-%s-%x.toml", time.Now().UTC().Format("20060102T150405.000000000Z"), source, rand.Text(), sha256.Sum256(m.last))
	path := filepath.Join(m.history.dir, id)
	if err := replaceFile(path, m.last, nil); err != nil {
		return err
	}
	if source == "file" && !unchanged(m.path, data) {
		os.Remove(path)
		return errConflict
	}
	if source != "file" {
		if err := replaceFile(m.path, data, m.last); err != nil {
			os.Remove(path)
			return err
		}
	}
	m.history.prune()
	return nil
}
