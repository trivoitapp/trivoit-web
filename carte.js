// Carte Google Maps de la version web (Maps JavaScript API, marqueurs avancés avec le Map ID).
// L'appli (EventMap.wasmJs.kt) crée la carte dans un élément HTML posé devant elle (WebElementView), puis
// lui envoie les pings en JSON à chaque changement. Mêmes pings qu'Android : ping rouge pour l'évènement,
// ping de la couleur de la voiture pour son départ, rond de sa couleur pour ses passagers, étoile grise
// pour les personnes sans voiture.
(function () {
    var loading = null;
    var maps = [];
    // Cartes Google déjà créées et libres (évènement refermé) : Google facture chaque création de carte, alors
    // l'évènement suivant reprend l'une d'elles au lieu d'en créer une nouvelle.
    var spare = [];

    // Charge l'API une seule fois. Un échec (pas de réseau) permet de réessayer à la carte suivante.
    function loadApi(key) {
        if (loading) return loading;
        loading = new Promise(function (resolve, reject) {
            window.__trivoitMapsReady = function () { resolve(); };
            var script = document.createElement("script");
            script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) +
                "&v=weekly&libraries=marker&language=fr&region=FR&loading=async&callback=__trivoitMapsReady";
            script.async = true;
            script.onerror = function () {
                loading = null;
                script.remove();
                reject(new Error("Maps JavaScript API"));
            };
            document.head.appendChild(script);
        });
        return loading;
    }

    // Clé refusée par Google (mauvaise clé, site non autorisé, API non activée) : Google appelle cette fonction.
    window.gm_authFailure = function () {
        maps.forEach(showError);
    };

    // Le message se pose sur la carte, sans retirer ce que Google y a mis (il y travaille peut-être encore).
    function showError(handle) {
        if (handle.failed) return;
        handle.failed = true;
        handle.markers.forEach(function (marker) { marker.map = null; });
        handle.markers = [];
        var box = document.createElement("div");
        handle.errorBox = box;
        box.textContent = handle.errorText;
        box.style.cssText = "position:absolute;inset:0;z-index:10;display:flex;align-items:center;justify-content:center;" +
            "padding:16px;text-align:center;font:15px system-ui,-apple-system,sans-serif;background:#E7E1D8;color:#1C1B1A;";
        handle.element.appendChild(box);
    }

    // Rond cerclé de blanc (passagers), avec l'initiale de leur voiture, ou étoile à cinq branches cerclée
    // de blanc (sans voiture).
    function dot(color, label) {
        var element = document.createElement("div");
        var size = label ? 18 : 12;
        element.style.cssText = "width:" + size + "px;height:" + size + "px;border-radius:50%;border:2px solid #fff;" +
            "box-shadow:0 0 2px rgba(0,0,0,.4);transform:translateY(50%);display:flex;align-items:center;" +
            "justify-content:center;font:700 " + (label.length > 1 ? 8 : 10) + "px system-ui,-apple-system,sans-serif;" +
            "color:#fff;text-shadow:0 0 2px rgba(0,0,0,.6);background:" + color;
        element.textContent = label;
        return element;
    }

    function star(color) {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("width", "26");
        svg.setAttribute("height", "26");
        svg.setAttribute("viewBox", "-13 -13 26 26");
        svg.style.transform = "translateY(50%)";
        function path(outer, fill) {
            var points = [];
            for (var i = 0; i < 10; i++) {
                var radius = i % 2 === 0 ? outer : outer * 0.45;
                var angle = Math.PI / 5 * i - Math.PI / 2;
                points.push((radius * Math.cos(angle)).toFixed(2) + "," + (radius * Math.sin(angle)).toFixed(2));
            }
            var shape = document.createElementNS(ns, "polygon");
            shape.setAttribute("points", points.join(" "));
            shape.setAttribute("fill", fill);
            svg.appendChild(shape);
        }
        path(13, "#fff");
        path(10.1, color);
        return svg;
    }

    function content(marker) {
        if (marker.kind === "dot") return dot(marker.color, marker.label || "");
        if (marker.kind === "star") return star(marker.color);
        var pin = new google.maps.marker.PinElement({
            background: marker.color,
            borderColor: marker.border,
            glyphColor: marker.border
        });
        // L'initiale de la voiture à la place du point du ping (glyphText dans les versions récentes de l'API).
        if (marker.label) {
            if ("glyphText" in pin) pin.glyphText = marker.label;
            else pin.glyph = marker.label;
        }
        return pin;
    }

    // Bulle du ping touché : son nom et son adresse, comme sous Android (textes des participants : jamais du HTML).
    function bubble(marker) {
        var box = document.createElement("div");
        box.style.cssText = "font:14px system-ui,-apple-system,sans-serif;color:#1C1B1A;max-width:220px;";
        var title = document.createElement("div");
        title.style.fontWeight = "600";
        title.textContent = marker.title;
        box.appendChild(title);
        if (marker.snippet) {
            var snippet = document.createElement("div");
            snippet.textContent = marker.snippet;
            box.appendChild(snippet);
        }
        return box;
    }

    function draw(handle) {
        if (!handle.map || !handle.data || handle.failed) return;
        handle.markers.forEach(function (marker) { marker.map = null; });
        handle.markers = [];
        handle.data.markers.forEach(function (data) {
            var marker = new google.maps.marker.AdvancedMarkerElement({
                map: handle.map,
                position: { lat: data.lat, lng: data.lng },
                content: content(data),
                title: data.title,
                zIndex: data.z,
                gmpClickable: true
            });
            if (data.opacity < 1) marker.style.opacity = String(data.opacity);
            marker.addEventListener("gmp-click", function () {
                handle.info.setContent(bubble(data));
                handle.info.open({ anchor: marker, map: handle.map });
                if (data.car) handle.onCarClick(data.id);
            });
            handle.markers.push(marker);
        });
        // Recadre seulement quand les lieux changent (pas quand on choisit une voiture).
        if (handle.data.fitKey !== handle.fitKey) {
            handle.fitKey = handle.data.fitKey;
            handle.userMoved = false;
            fit(handle);
        }
    }

    // Cadre les lieux. La marge suit la taille de la carte : 48 px de chaque côté sur une carte de 100 px de
    // haut (panneau remonté) ne laisseraient aucune place, et Google montrerait le monde entier. En haut, un
    // peu plus, pour la tête des pings. Trop petite, la carte attend de grandir (voir watchSize).
    function fit(handle) {
        if (!handle.map || !handle.data) return;
        var points = handle.data.fit;
        var width = handle.element.clientWidth;
        var height = handle.element.clientHeight;
        if (!points.length || width < 80 || height < 80) return;
        handle.fitting = true;
        if (points.length === 1) {
            handle.map.setCenter({ lat: points[0][0], lng: points[0][1] });
            handle.map.setZoom(11);
        } else {
            var bounds = new google.maps.LatLngBounds();
            points.forEach(function (point) { bounds.extend({ lat: point[0], lng: point[1] }); });
            var margin = Math.round(Math.min(48, width / 6, height / 6));
            handle.map.fitBounds(bounds, { top: Math.round(Math.min(margin + 32, height / 3)), right: margin, bottom: margin, left: margin });
        }
    }

    // La carte grandit ou rétrécit avec le panneau : elle se recadre, tant qu'on ne l'a pas déplacée soi-même.
    function watchSize(handle) {
        if (typeof ResizeObserver !== "function") return;
        var pending = false;
        handle.resize = new ResizeObserver(function () {
            if (pending) return;
            pending = true;
            requestAnimationFrame(function () {
                pending = false;
                if (!handle.userMoved && !handle.failed) fit(handle);
            });
        });
        handle.resize.observe(handle.element);
    }

    // Un déplacement ou un zoom fait à la main arrête le recadrage automatique, jusqu'au prochain changement
    // de lieux. Ceux de fit() ne comptent pas (handle.fitting, jusqu'à ce que la carte soit posée).
    function watchUser(map) {
        map.addListener("dragstart", function () {
            if (map.__trivoit) map.__trivoit.userMoved = true;
        });
        map.addListener("zoom_changed", function () {
            var handle = map.__trivoit;
            if (handle && !handle.fitting) handle.userMoved = true;
        });
        map.addListener("idle", function () {
            if (map.__trivoit) map.__trivoit.fitting = false;
        });
    }

    window.TrivoitCarte = {
        // element : le div de la carte ; onCarClick(id) : une voiture touchée ; errorText : message si Google refuse.
        create: function (element, key, mapId, errorText, onCarClick) {
            element.style.cssText = "position:relative;width:100%;height:100%;";
            var handle = {
                element: element, errorText: errorText, onCarClick: onCarClick,
                map: null, info: null, mapElement: null, data: null, userMoved: false, fitting: false, resize: null, json: null, fitKey: null, markers: [], failed: false, errorBox: null
            };
            element.__trivoit = handle;
            maps.push(handle);
            loadApi(key).then(function () {
                if (handle.failed || maps.indexOf(handle) < 0) return;
                var reused = spare.pop();
                if (reused) {
                    handle.map = reused.map;
                    handle.info = reused.info;
                    handle.mapElement = reused.element;
                    element.appendChild(reused.element);
                    // La France entière en attendant les pings, comme une carte neuve.
                    handle.fitting = true;
                    handle.map.setCenter({ lat: 46.6, lng: 2.4 });
                    handle.map.setZoom(5);
                } else {
                    handle.mapElement = document.createElement("div");
                    handle.mapElement.style.cssText = "position:absolute;inset:0;";
                    element.appendChild(handle.mapElement);
                    handle.map = new google.maps.Map(handle.mapElement, {
                        // La France entière en attendant les pings.
                        center: { lat: 46.6, lng: 2.4 },
                        zoom: 5,
                        mapId: mapId,
                        disableDefaultUI: true,
                        clickableIcons: false,
                        // Un doigt suffit pour déplacer la carte (pas de « utilisez deux doigts »).
                        gestureHandling: "greedy"
                    });
                    handle.info = new google.maps.InfoWindow();
                    watchUser(handle.map);
                }
                handle.map.__trivoit = handle;
                watchSize(handle);
                draw(handle);
            }, function () {
                showError(handle);
            });
        },

        // json : { markers: [...], fit: [[lat, lng], ...], fitKey } ; hidden : une fenêtre de l'appli est ouverte ;
        // errorText : le message, qui peut arriver après la création (l'appli charge ses textes en arrière-plan).
        update: function (element, json, hidden, errorText) {
            var handle = element.__trivoit;
            if (!handle) return;
            handle.errorText = errorText;
            if (handle.errorBox) handle.errorBox.textContent = errorText;
            // Cachée, la carte laisse aussi passer les touchers vers la fenêtre de l'appli.
            element.style.visibility = hidden ? "hidden" : "";
            if (element.parentElement) element.parentElement.style.pointerEvents = hidden ? "none" : "";
            if (hidden && handle.info) handle.info.close();
            if (json === handle.json) return;
            handle.json = json;
            handle.data = JSON.parse(json);
            draw(handle);
        },

        destroy: function (element) {
            var handle = element.__trivoit;
            if (!handle) return;
            handle.markers.forEach(function (marker) { marker.map = null; });
            handle.markers = [];
            if (handle.resize) handle.resize.disconnect();
            if (handle.map && handle.map.__trivoit === handle) handle.map.__trivoit = null;
            maps.splice(maps.indexOf(handle), 1);
            element.__trivoit = null;
            // La carte est mise de côté pour l'évènement suivant (sauf si Google a refusé la clé).
            if (handle.map && !handle.failed) {
                handle.info.close();
                handle.mapElement.remove();
                spare.push({ map: handle.map, info: handle.info, element: handle.mapElement });
            }
        }
    };
})();
