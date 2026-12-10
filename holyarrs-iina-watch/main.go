// HolyArrs plugin that serves finished IINA plays as a media server's watch
// history. The IINA plugin writes plays.json into the granted folder.

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type job struct {
	ID      string          `json:"id"`
	Op      string          `json:"op"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

type play struct {
	Account     string   `json:"account"`
	AccountName string   `json:"account_name"`
	Kind        string   `json:"kind"`
	IDs         []string `json:"ids"`
	Season      int      `json:"season"`
	Episode     int      `json:"episode"`
	Plays       int      `json:"plays"`
	LastPlayed  string   `json:"last_played"`
}

type watchFile struct {
	Plays []play `json:"plays"`
}

func main() {
	target := strings.TrimRight(os.Getenv("HOLYARRS_PLUGIN_TARGET"), "/")
	token := os.Getenv("HOLYARRS_PLUGIN_TOKEN")
	folder := os.Getenv("HOLYARRS_PLUGIN_FOLDER_IINA")
	if target == "" || token == "" || folder == "" {
		fmt.Println("holyarrs-iina-watch: missing target, token or folder")
		os.Exit(1)
	}

	client := &http.Client{Timeout: 40 * time.Second}
	for {
		j, ok := poll(client, target, token)
		if !ok {
			time.Sleep(time.Second)
			continue
		}
		data := answer(j.Op, folder)
		post(client, target, token, j.ID, data)
	}
}

func request(client *http.Client, target, token, method, path string, body io.Reader) (*http.Response, error) {
	req, err := http.NewRequest(method, target+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return client.Do(req)
}

func poll(client *http.Client, target, token string) (job, bool) {
	var out job
	res, err := request(client, target, token, http.MethodGet, "/api/v1/plugin-hooks/mediaserver", nil)
	if err != nil {
		return out, false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return out, false
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); err != nil {
		return out, false
	}
	return out, out.ID != ""
}

func post(client *http.Client, target, token, id string, data any) {
	raw, err := json.Marshal(map[string]any{"job": id, "data": data})
	if err != nil {
		return
	}
	res, err := request(client, target, token, http.MethodPost, "/api/v1/plugin-hooks/mediaserver", strings.NewReader(string(raw)))
	if err != nil {
		return
	}
	res.Body.Close()
}

func answer(op, folder string) any {
	switch op {
	case "health":
		return map[string]string{"name": "IINA Watch History", "version": "1.0.0"}
	case "libraries":
		return []any{}
	case "people":
		return []map[string]string{{"id": "iina", "name": "IINA"}}
	case "refresh", "item_link":
		return map[string]any{}
	case "watch_history":
		return readPlays(folder)
	default:
		return map[string]any{}
	}
}

func readPlays(folder string) any {
	path := filepath.Join(folder, "plays.json")
	b, err := os.ReadFile(path)
	if err != nil {
		return map[string]any{"plays": []any{}, "next": ""}
	}
	var in watchFile
	if err := json.Unmarshal(b, &in); err != nil || in.Plays == nil {
		return map[string]any{"plays": []any{}, "next": ""}
	}
	plays := make([]play, 0, len(in.Plays))
	for _, p := range in.Plays {
		if p.Account == "" || len(p.IDs) == 0 {
			continue
		}
		if p.Kind != "movie" && p.Kind != "episode" {
			continue
		}
		if p.Plays < 1 {
			p.Plays = 1
		}
		plays = append(plays, p)
	}
	return map[string]any{"plays": plays, "next": ""}
}
