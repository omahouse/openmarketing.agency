# slow-report (kit fixture)

A one-page fixture with one real wait: "Build report" takes 9 s. It tests the speed pass (`speed.mjs`, format V11 `speed-demo`).
It is not a product. Videos made from it are test output only; never publish them.

    python3 -m http.server 9012 --bind 127.0.0.1 -d testapps/slow-report   # then http://127.0.0.1:9012/
