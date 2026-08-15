// Command app is the scaffold this preset boots: enough to prove the service
// graph works end to end, and nothing a real project would have to unpick.
package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
)

func newMux() *http.ServeMux {
	mux := http.NewServeMux()

	// The gateway's health route proxies here; devctl expects 204.
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, "<!doctype html><title>go preset</title>"+
			"<h1>Go preset</h1><p>Served by the app container.</p>")
	})

	return mux
}

func main() {
	addr := ":3000"
	if port := os.Getenv("APP_PORT"); port != "" {
		addr = ":" + port
	}
	log.Printf("listening on %s", addr)
	if err := http.ListenAndServe(addr, newMux()); err != nil {
		log.Fatal(err)
	}
}
