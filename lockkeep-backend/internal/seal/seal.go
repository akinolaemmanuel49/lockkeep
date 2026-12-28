// Package seal implements the server-managed encryption used by the shared
// vault and sensitive account metadata. Each secret path gets a distinct
// AES-256-GCM key derived via HKDF-SHA256 from the deployment KEK ring.
package seal

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"

	appcrypto "github.com/akinolaemmanuel49/lockkeep-backend/internal/crypto"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type Sealer struct {
	keys           map[int][]byte
	currentVersion int
}

// New creates a single-key v1 Sealer. If master is empty, an ephemeral random
// key is generated.
func New(master []byte) (*Sealer, error) {
	if len(master) == 0 {
		master = make([]byte, 32)
		if _, err := io.ReadFull(rand.Reader, master); err != nil {
			return nil, err
		}
	}
	cp := make([]byte, len(master))
	copy(cp, master)
	return &Sealer{
		keys:           map[int][]byte{1: cp},
		currentVersion: 1,
	}, nil
}

// NewRing creates a versioned Sealer from a map of keyVersion -> key material.
func NewRing(keys map[int][]byte, currentVersion int) (*Sealer, error) {
	if len(keys) == 0 {
		return New(nil)
	}
	copied := make(map[int][]byte, len(keys))
	for v, k := range keys {
		if v <= 0 || len(k) == 0 {
			continue
		}
		cp := make([]byte, len(k))
		copy(cp, k)
		copied[v] = cp
	}
	if len(copied) == 0 {
		return New(nil)
	}
	if _, ok := copied[currentVersion]; !ok {
		for v := range copied {
			if v > currentVersion {
				currentVersion = v
			}
		}
	}
	return &Sealer{
		keys:           copied,
		currentVersion: currentVersion,
	}, nil
}

func (s *Sealer) CurrentVersion() int {
	return s.currentVersion
}

func (s *Sealer) masterFor(keyVersion int) ([]byte, error) {
	if keyVersion <= 0 {
		keyVersion = 1
	}
	k, ok := s.keys[keyVersion]
	if !ok {
		return nil, fmt.Errorf("unknown KEK version %d", keyVersion)
	}
	return k, nil
}

func (s *Sealer) pathKey(keyVersion int, orgID, pathID bson.ObjectID) ([]byte, error) {
	master, err := s.masterFor(keyVersion)
	if err != nil {
		return nil, err
	}
	return appcrypto.DeriveKey(master, nil, "lockkeep:path:"+orgID.Hex()+":"+pathID.Hex(), 32)
}

// aad binds ciphertext to (org, secret path, version).
func aad(orgID, pathID bson.ObjectID, version int) []byte {
	return []byte(orgID.Hex() + "|" + pathID.Hex() + "|" + itoa(version))
}

func (s *Sealer) SealJSON(orgID, pathID bson.ObjectID, version int, value any) (ciphertext, nonce []byte, err error) {
	ciphertext, nonce, _, err = s.SealJSONVersioned(orgID, pathID, version, value)
	return ciphertext, nonce, err
}

func (s *Sealer) SealJSONVersioned(orgID, pathID bson.ObjectID, version int, value any) (ciphertext, nonce []byte, keyVersion int, err error) {
	kv := s.currentVersion
	key, err := s.pathKey(kv, orgID, pathID)
	if err != nil {
		return nil, nil, 0, err
	}
	plaintext, err := json.Marshal(value)
	if err != nil {
		return nil, nil, 0, err
	}
	ct, n, err := appcrypto.Seal(key, plaintext, aad(orgID, pathID, version))
	if err != nil {
		return nil, nil, 0, err
	}
	return ct, n, kv, nil
}

func (s *Sealer) OpenJSON(orgID, pathID bson.ObjectID, version int, ciphertext, nonce []byte, out any) error {
	return s.OpenJSONVersioned(orgID, pathID, version, 1, ciphertext, nonce, out)
}

func (s *Sealer) OpenJSONVersioned(orgID, pathID bson.ObjectID, version, keyVersion int, ciphertext, nonce []byte, out any) error {
	key, err := s.pathKey(keyVersion, orgID, pathID)
	if err != nil {
		return err
	}
	plaintext, err := appcrypto.Open(key, ciphertext, nonce, aad(orgID, pathID, version))
	if err != nil {
		return err
	}
	return json.Unmarshal(plaintext, out)
}

// SealBytes encrypts arbitrary bytes under the current KEK scoped to purpose + id.
func (s *Sealer) SealBytes(purpose string, id bson.ObjectID, plaintext []byte) (ciphertext, nonce []byte, err error) {
	master, err := s.masterFor(s.currentVersion)
	if err != nil {
		return nil, nil, err
	}
	key, err := appcrypto.DeriveKey(master, nil, "lockkeep:"+purpose+":"+id.Hex(), 32)
	if err != nil {
		return nil, nil, err
	}
	return appcrypto.Seal(key, plaintext, []byte(purpose+"|"+id.Hex()))
}

// OpenBytes decrypts bytes sealed by SealBytes.
func (s *Sealer) OpenBytes(purpose string, id bson.ObjectID, ciphertext, nonce []byte) ([]byte, error) {
	master, err := s.masterFor(s.currentVersion)
	if err != nil {
		return nil, err
	}
	key, err := appcrypto.DeriveKey(master, nil, "lockkeep:"+purpose+":"+id.Hex(), 32)
	if err != nil {
		return nil, err
	}
	return appcrypto.Open(key, ciphertext, nonce, []byte(purpose+"|"+id.Hex()))
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}
