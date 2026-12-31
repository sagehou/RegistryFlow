package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	totpDigits    = 6
	totpPeriod    = 30
	totpSkew      = 1
	maxB32Secret  = 128
	preAuthTTL    = 5 * time.Minute
	preAuthMaxTry = 5
)

var b32NoPad = base32.StdEncoding.WithPadding(base32.NoPadding)

type totpFile struct {
	Enabled  bool   `json:"enabled"`
	Secret   string `json:"secret"`
	UsedStep int64  `json:"usedStep,omitempty"`
}

// totpStore keeps the authenticator secret outside config.toml so config edits
// never touch it and configuration rollbacks never disable 2FA.
type totpStore struct {
	mu       sync.Mutex
	path     string
	enabled  bool
	secret   string
	usedStep int64
}

func newTOTPStore(m *manager) (*totpStore, error) {
	path := strings.TrimSpace(os.Getenv("ADMIN_TOTP_FILE"))
	if path == "" {
		path = filepath.Join(filepath.Dir(m.path), "admin-totp.json")
	}
	s := &totpStore{path: path}
	fi, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil || !fi.Mode().IsRegular() || fi.Mode().Perm()&0077 != 0 {
		return nil, errors.New("ADMIN_TOTP_FILE must be a regular 0600 file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, errors.New("cannot read ADMIN_TOTP_FILE")
	}
	var doc totpFile
	if json.Unmarshal(data, &doc) != nil || !doc.Enabled || !validTOTPSecret(doc.Secret) {
		return nil, errors.New("ADMIN_TOTP_FILE is invalid")
	}
	s.enabled = true
	s.secret = doc.Secret
	s.usedStep = doc.UsedStep
	return s, nil
}

func validTOTPSecret(raw string) bool {
	secret := strings.ToUpper(strings.TrimRight(strings.TrimSpace(raw), "="))
	if len(secret) < 16 || len(secret) > maxB32Secret {
		return false
	}
	key, err := b32NoPad.DecodeString(secret)
	return err == nil && len(key) >= 16
}

func normalizeTOTPSecret(raw string) string {
	return strings.ToUpper(strings.TrimRight(strings.TrimSpace(raw), "="))
}

func decodeTOTPSecret(raw string) ([]byte, error) {
	if !validTOTPSecret(raw) {
		return nil, errors.New("invalid secret")
	}
	return b32NoPad.DecodeString(normalizeTOTPSecret(raw))
}

func hotpCode(key []byte, counter uint64) uint32 {
	var buf [8]byte
	binary.BigEndian.PutUint64(buf[:], counter)
	mac := hmac.New(sha1.New, key)
	mac.Write(buf[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	return (binary.BigEndian.Uint32(sum[offset:offset+4]) & 0x7fffffff) % 1000000
}

func totpAt(key []byte, at time.Time) uint32 {
	return hotpCode(key, uint64(at.Unix()/totpPeriod))
}

func formatCode(v uint32) string {
	return fmt.Sprintf("%06d", v)
}

func equalCode(a, b string) bool {
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func (s *totpStore) persistLocked(enabled bool, secret string, usedStep int64) error {
	doc := totpFile{Enabled: enabled, Secret: secret, UsedStep: usedStep}
	data, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := replaceFile(s.path, data, nil); err != nil {
		return err
	}
	if err := os.Chmod(s.path, 0600); err != nil {
		return err
	}
	s.enabled = enabled
	s.secret = secret
	s.usedStep = usedStep
	return nil
}

func (s *totpStore) isEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.enabled
}

// verify checks a code against a given secret or the stored secret, with optional
// ±1 step clock-skew window. When consume is true the matched time step is recorded
// atomically so the same code cannot be replayed within its validity window.
func (s *totpStore) verify(candidateSecret, code string, consume bool) bool {
	code = strings.TrimSpace(code)
	if len(code) != totpDigits {
		return false
	}
	for _, ch := range code {
		if ch < '0' || ch > '9' {
			return false
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	secret := candidateSecret
	if secret == "" {
		if !s.enabled {
			return false
		}
		secret = s.secret
	}
	key, err := decodeTOTPSecret(secret)
	if err != nil {
		return false
	}
	step := time.Now().Unix() / totpPeriod
	for delta := int64(-totpSkew); delta <= totpSkew; delta++ {
		candidate := step + delta
		if candidate < 0 {
			continue
		}
		if consume && candidateSecret == "" && candidate <= s.usedStep {
			continue
		}
		if equalCode(formatCode(hotpCode(key, uint64(candidate))), code) {
			if consume && candidateSecret == "" {
				if err := s.persistLocked(true, secret, candidate); err != nil {
					return false
				}
			}
			return true
		}
	}
	return false
}

func (s *totpStore) beginEnrollment() (secret, uri string, err error) {
	raw := make([]byte, 20)
	if _, err = rand.Read(raw); err != nil {
		return "", "", err
	}
	secret = b32NoPad.EncodeToString(raw)
	uri = totpProvisioningURI(secret)
	return secret, uri, nil
}

func totpProvisioningURI(secret string) string {
	return "otpauth://totp/" + url.PathEscape("RegistryFlow:admin") +
		"?secret=" + secret +
		"&issuer=" + url.PathEscape("RegistryFlow") +
		"&algorithm=SHA1&digits=6&period=30"
}

// activate verifies the first code for a pending enrollment secret and then
// persists the secret atomically.
func (s *totpStore) activate(secret, code string) error {
	if !s.verify(secret, code, false) {
		return errors.New("invalid_code")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.persistLocked(true, normalizeTOTPSecret(secret), 0); err != nil {
		return err
	}
	return nil
}

func (s *totpStore) disable() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.Remove(s.path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	s.enabled = false
	s.secret = ""
	s.usedStep = 0
	return nil
}

type preAuthGrant struct {
	expires  time.Time
	attempts int
}

type preAuthStore struct {
	mu     sync.Mutex
	grants map[string]preAuthGrant
}

func newPreAuthStore() *preAuthStore {
	return &preAuthStore{grants: make(map[string]preAuthGrant)}
}

func (p *preAuthStore) issue() string {
	token := rand.Text()
	p.mu.Lock()
	now := time.Now()
	for id, g := range p.grants {
		if !now.Before(g.expires) {
			delete(p.grants, id)
		}
	}
	if len(p.grants) >= 128 {
		for id := range p.grants {
			delete(p.grants, id)
			break
		}
	}
	p.grants[token] = preAuthGrant{expires: now.Add(preAuthTTL)}
	p.mu.Unlock()
	return token
}

func (p *preAuthStore) valid(token string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	g, ok := p.grants[token]
	if !ok || !time.Now().Before(g.expires) || g.attempts >= preAuthMaxTry {
		if ok {
			delete(p.grants, token)
		}
		return false
	}
	return true
}

// fail records one bad code and returns whether the grant is still usable.
func (p *preAuthStore) fail(token string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	g, ok := p.grants[token]
	if !ok || !time.Now().Before(g.expires) {
		delete(p.grants, token)
		return false
	}
	g.attempts++
	if g.attempts >= preAuthMaxTry {
		delete(p.grants, token)
		return false
	}
	p.grants[token] = g
	return true
}

func (p *preAuthStore) revoke(token string) {
	p.mu.Lock()
	delete(p.grants, token)
	p.mu.Unlock()
}
