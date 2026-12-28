PYTHON ?= python3

.PHONY: check dist
check:
	node --test products/moli/web-fetch/test/*.mjs
	cd products/moli/web-fetch/benchmark && $(PYTHON) -m unittest discover
	$(PYTHON) scripts/check.py

dist:
	@state=$$(git status --porcelain --untracked-files=no) && test -z "$$state" || { echo "Build from a clean Git checkout"; exit 1; }
	$(PYTHON) scripts/check.py
	mkdir -p dist
	TZ=UTC git archive --format=zip --prefix=lexmount-examples-$(VERSION)/ -o dist/lexmount-examples-$(VERSION).zip HEAD
	node products/moli/web-fetch/bundle.mjs > dist/moli-web-fetch.sh
	cd dist && shasum -a 256 lexmount-examples-$(VERSION).zip moli-web-fetch.sh > SHA256SUMS

VERSION := $(shell cat VERSION)
