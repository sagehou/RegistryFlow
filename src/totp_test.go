package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestHOTPRFC4226Vectors(t *testing.T) {
	vectors := []string{"755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"}
	key := []byte("12345678901234567890")
	for i, want := range vectors {
		if got := formatCode(hotpCode(key, uint64(i))); got != want {
			t.Fatalf("hotp(%d) = %s, want %s", i, got, want)
		}
	}
}

func TestTOTPRFC6238Vectors(t *testing.T) {
	// RFC 6238 Appendix B SHA-1 8-digit codes reduced to 6 digits
	vectors := map[int64]uint32{
		59:         287082,
		1111111109: 81804,
		1111111111: 50471,
		1234567890: 5924,
		2000000000: 279037,
	}
	key := []byte("12345678901234567890")
	for ts, want := range vectors {
		if got := totpAt(key, time.Unix(ts, 0)); got != want {
			t.Fatalf("totp(%d) = %s, want %s", ts, formatCode(got), formatCode(want))
		}
	}
}

func TestTOTPStoreLifecycleAndReplay(t *testing.T) {
	m := setup(t, shared)
	s, err := newTOTPStore(m)
	if err != nil || s.isEnabled() {
		t.Fatal("expected disabled store", err)
	}
	secret, uri, err := s.beginEnrollment()
	if err != nil || !strings.HasPrefix(uri, "otpauth://totp/") || !validTOTPSecret(secret) {
		t.Fatal("bad enrollment", secret, uri, err)
	}
	key, err := decodeTOTPSecret(secret)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.activate(secret, "00000"); err == nil {
		t.Fatal("accepted malformed code")
	}
	badCode := (totpAt(key, time.Now()) + 1) % 1000000
	if err := s.activate(secret, formatCode(badCode)); err == nil {
		t.Fatal("accepted wrong code")
	}
	now := time.Now()
	// Find a code in a non-current step or accept current step for activation (activation does not consume step)
	code := formatCode(totpAt(key, now))
	if err := s.activate(secret, code); err != nil {
		t.Fatal("activation failed", err)
	}
	fi, err := os.Stat(s.path)
	if err != nil || fi.Mode().Perm() != 0600 {
		t.Fatal("unsafe totp file", fi, err)
	}
	// Same code for login must be allowed on first use, then rejected on replay
	if !s.verify("", code, true) {
		t.Fatal("first login code rejected")
	}
	if s.verify("", code, true) {
		t.Fatal("replayed code accepted")
	}
	// Restart store from disk
	reloaded, err := newTOTPStore(m)
	if err != nil || !reloaded.isEnabled() {
		t.Fatal("store did not survive reload", err)
	}
	// Tight permissions check on reload
	if err := os.Chmod(s.path, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := newTOTPStore(m); err == nil {
		t.Fatal("accepted world-readable totp file")
	}
	_ = os.Chmod(s.path, 0600)
}

func loginPOST(h http.Handler, form url.Values, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", adminBase+"login", strings.NewReader(form.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("Accept", "application/json")
	for _, c := range cookies {
		if c != nil {
			r.AddCookie(c)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func cookieByName(w *httptest.ResponseRecorder, name string) *http.Cookie {
	for _, c := range w.Result().Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func TestAdminTOTPEnrollAndTwoFactorLogin(t *testing.T) {
	m := setup(t, shared)
	h, err := adminHandlerWithTOTP(m, testPassword)
	if err != nil {
		t.Fatal(err)
	}
	// TOTP management requires full session and X-RegistryFlow-Admin header
	requireCode(t, performRequest(h, "POST", adminBase+"totp/enroll", ""), 401)
	r := httptest.NewRequest("POST", adminBase+"totp/enroll", nil)
	r.AddCookie(loginCookie(h))
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	requireCode(t, w, 403) // missing X-RegistryFlow-Admin

	// Enroll with authorized session
	session := loginCookie(h)
	reqEnroll := httptest.NewRequest("POST", adminBase+"totp/enroll", nil)
	reqEnroll.Header.Set("X-RegistryFlow-Admin", "1")
	reqEnroll.AddCookie(session)
	w = httptest.NewRecorder()
	h.ServeHTTP(w, reqEnroll)
	requireCode(t, w, 200)
	var enroll struct {
		Secret string `json:"secret"`
		URI    string `json:"uri"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &enroll); err != nil || enroll.Secret == "" || enroll.URI == "" {
		t.Fatal("bad enroll response", w.Body.String())
	}
	key, _ := decodeTOTPSecret(enroll.Secret)
	activateForm := url.Values{"code": {formatCode(totpAt(key, time.Now()))}}
	reqActivate := httptest.NewRequest("POST", adminBase+"totp/activate", strings.NewReader(activateForm.Encode()))
	reqActivate.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	reqActivate.Header.Set("X-RegistryFlow-Admin", "1")
	reqActivate.AddCookie(session)
	w = httptest.NewRecorder()
	h.ServeHTTP(w, reqActivate)
	requireCode(t, w, 200)

	if _, err := os.Stat(filepath.Join(filepath.Dir(m.path), "admin-totp.json")); err != nil {
		t.Fatal("secret file missing", err)
	}

	// Password alone must not issue a session
	w = loginPOST(h, url.Values{"username": []string{"admin"}, "password": []string{testPassword}})
	requireCode(t, w, http.StatusUnauthorized)
	if !strings.Contains(w.Body.String(), "totp_required") || cookieByName(w, "rf_session") != nil {
		t.Fatal("password alone granted session or missing totp_required", w.Body.String())
	}
	pre := cookieByName(w, "rf_preauth")
	if pre == nil || pre.Path != "/api/v1/login" || !pre.HttpOnly {
		t.Fatal("bad preauth cookie")
	}
	// Preauth cookie must not access protected resources
	r = httptest.NewRequest("GET", adminBase+"status", nil)
	r.AddCookie(pre)
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	requireCode(t, w, http.StatusUnauthorized)

	// Pick a code not yet marked used (advance one step if current code equals activation code)
	code := formatCode(totpAt(key, time.Now().Add(totpPeriod*time.Second)))
	// Wrong OTP is rejected and grant survives a single mistake
	wrongOTP := formatCode((hotpCode(key, uint64(time.Now().Unix()/totpPeriod)) + 1) % 1000000)
	w = loginPOST(h, url.Values{"username": []string{"admin"}, "password": []string{testPassword}, "otp": []string{wrongOTP}}, pre)
	requireCode(t, w, http.StatusUnauthorized)
	if !strings.Contains(w.Body.String(), "invalid_totp") {
		t.Fatal("expected invalid_totp", w.Body.String())
	}
	w = loginPOST(h, url.Values{"username": []string{"admin"}, "password": []string{testPassword}, "otp": []string{code}}, pre)
	requireCode(t, w, http.StatusSeeOther)
	fullSession := cookieByName(w, "rf_session")
	if fullSession == nil || fullSession.Value == session.Value {
		t.Fatal("expected rotated full session")
	}
	// Preauth cookie is cleared on success
	if pc := cookieByName(w, "rf_preauth"); pc != nil && pc.MaxAge != -1 {
		t.Fatal("preauth cookie was not cleared")
	}
	// Reusing the same TOTP code is blocked
	w = loginPOST(h, url.Values{"username": []string{"admin"}, "password": []string{testPassword}, "otp": []string{code}}, preAuthFromStoreHelper(h, t, testPassword))
	requireCode(t, w, http.StatusUnauthorized)
	if !strings.Contains(w.Body.String(), "invalid_totp") {
		t.Fatal("replay was not rejected", w.Body.String())
	}

	// Protected status works with new full session
	rStatus := httptest.NewRequest("GET", adminBase+"status", nil)
	rStatus.AddCookie(fullSession)
	wStatus := httptest.NewRecorder()
	h.ServeHTTP(wStatus, rStatus)
	requireCode(t, wStatus, http.StatusOK)
}

func preAuthFromStoreHelper(h http.Handler, t *testing.T, password string) *http.Cookie {
	t.Helper()
	w := loginPOST(h, url.Values{"username": []string{"admin"}, "password": []string{testPassword}})
	requireCode(t, w, http.StatusUnauthorized)
	return cookieByName(w, "rf_preauth")
}
