(function () {
  let store = window.STORE;
  if (!store) return;

  const privilegeByName = {};
  if (window.PRIVILEGES) {
    store.products.forEach(function (product) {
      if (window.PRIVILEGES[product.id]) privilegeByName[product.name] = window.PRIVILEGES[product.id];
    });
  }
  const pageBase = location.origin + location.pathname.replace(/index\.html$/, "").replace(/[^/]*$/, "");
  const shopUrl = pageBase + "#shop";
  const publicShopUrl = window.PUBLIC_SHOP_URL || shopUrl;
  const loginUrl = "https://rustwin20.gamestores.app/api/v1/player.login?login";

  const state = {
    serverId: store.servers[0].id,
    categoryId: 0,
    query: "",
    slide: 0,
    productId: null
  };

  const cart = loadCart();
  const els = {
    serverList: document.getElementById("server-list"),
    tabs: document.getElementById("server-tabs"),
    cats: document.getElementById("cats"),
    grid: document.getElementById("grid"),
    search: document.getElementById("search"),
    count: document.getElementById("cart-count"),
    total: document.getElementById("cart-total"),
    body: document.getElementById("cart-body"),
    drawer: document.getElementById("drawer"),
    modal: document.getElementById("modal"),
    legal: document.getElementById("legal"),
    toast: document.getElementById("toast")
  };

  function privilegeFor(product) {
    if (window.PRIVILEGES && window.PRIVILEGES[product.id]) return window.PRIVILEGES[product.id];
    return privilegeByName[product.name] || null;
  }

  function playerRecord(data) {
    if (!data || data.logged === false || data.result === "fail") return null;
    const source = data.data && (data.data.player || data.data);
    if (!source || !source.username) return null;
    return source;
  }

  let currentPlayer = null;

  function paintPlayer(player) {
    currentPlayer = player;
    const link = document.getElementById("steam-login");
    const label = document.getElementById("steam-label");
    const balanceValue = document.getElementById("balance-value");
    const balanceNow = document.getElementById("balance-now");
    if (!player) {
      link.href = loginUrl;
      label.textContent = "Войти через Steam";
      balanceValue.textContent = "Пополнить";
      if (balanceNow) balanceNow.textContent = "Войди через Steam, чтобы увидеть баланс и пополнить его.";
      return;
    }
    label.textContent = player.username;
    link.href = shopUrl;
    const money = player.balance == null ? "0 ₽" : formatMoney(Number(player.balance));
    balanceValue.textContent = money;
    if (balanceNow) balanceNow.textContent = "Сейчас на балансе " + money + ".";
  }

  function loadPlayer() {
    return fetch("/api/v1/player.info", { credentials: "same-origin", headers: { "Accept": "application/json" } })
      .then(function (res) { return res.json(); })
      .then(function (data) { paintPlayer(playerRecord(data)); })
      .catch(function () { paintPlayer(null); });
  }

  function payCart() {
    if (!cart.length) {
      toast("Сначала добавь товар в корзину");
      return;
    }
    const lines = cart.slice();
    let index = 0;
    function next() {
      if (index >= lines.length) {
        cart.splice(0, cart.length);
        saveCart();
        renderCart();
        closeCart();
        loadPlayer();
        toast("Товар в игровой корзине. Забери его командой /store");
        return;
      }
      const line = lines[index];
      const product = productById(line.id);
      const body = { productId: line.id, amount: line.qty };
      if (product && product.servers && product.servers.length) {
        body.serverId = product.servers.indexOf(state.serverId) !== -1 ? state.serverId : product.servers[0];
      }
      fetch("/api/v1/products.purchase", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(body)
      }).then(function (res) { return res.json(); }).then(function (data) {
        if (data && data.logged === false) {
          toast("Сначала войди через Steam");
          window.location.href = loginUrl;
          return;
        }
        if (data && data.notEnoughMoneys) {
          const total = lines.reduce(function (sum, item) {
            const goods = productById(item.id);
            return sum + (goods ? salePrice(goods) * item.qty : 0);
          }, 0);
          toast("Не хватает баланса, открываю пополнение");
          window.location.href = "/api/v1/player.donate?amount=" + Math.max(1, Math.ceil(total));
          return;
        }
        if (!data || data.result !== "success") {
          toast((data && data.message) ? data.message : "Покупка не прошла");
          return;
        }
        index += 1;
        next();
      }).catch(function () {
        toast("Сначала войди через Steam");
        window.location.href = loginUrl;
      });
    }
    next();
  }

  function pruneCart() {
    for (let i = cart.length - 1; i >= 0; i -= 1) {
      if (!productById(cart[i].id)) cart.splice(i, 1);
    }
    saveCart();
  }

  function boot() {
    pruneCart();
    document.getElementById("steam-login").href = loginUrl;
    const linkLabel = document.querySelector("#copy-link span");
    if (linkLabel) linkLabel.textContent = publicShopUrl.replace(/^https?:\/\//, "");
    document.getElementById("link-official").href = publicShopUrl;
    document.getElementById("link-support").href = store.links.support;
    document.getElementById("link-tg").href = store.links.telegram;
    document.getElementById("link-vk").href = store.links.vk;
    renderServers();
    refreshOnline();
    renderCategories();
    renderProducts();
    renderCart();
  }

  setupSlider();
  bindChrome();
  if (!location.hash) history.replaceState(null, "", shopUrl);
  boot();
  loadPlayer();
  fetch("/api/catalog", { headers: { "Accept": "application/json" } })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      if (!data || !data.products || !data.products.length) return;
      store = data;
      const known = store.servers.some(function (server) { return server.id === state.serverId; });
      if (!known && store.servers.length) state.serverId = store.servers[0].id;
      boot();
    })
    .catch(function () {});

  function salePrice(product) {
    return Math.round(product.price * (100 - (product.discount || 0))) / 100;
  }

  function formatMoney(value) {
    const rounded = Math.round(value * 100) / 100;
    const digits = Number.isInteger(rounded) ? 0 : 2;
    return rounded.toLocaleString("ru-RU", {
      minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
      maximumFractionDigits: digits
    }) + " ₽";
  }

  function productById(id) {
    return store.products.find(function (item) { return item.id === id; });
  }

  function onServer(product, serverId) {
    if (!product.servers || product.servers.length === 0) return true;
    return product.servers.indexOf(serverId) !== -1;
  }

  function visibleProducts() {
    const q = state.query.trim().toLowerCase();
    return store.products.filter(function (product) {
      if (!onServer(product, state.serverId)) return false;
      if (state.categoryId && product.categoryId !== state.categoryId) return false;
      if (q && product.name.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function renderServers() {
    els.serverList.replaceChildren();
    els.tabs.replaceChildren();
    store.servers.forEach(function (server) {
      const selected = server.id === state.serverId;
      const card = document.createElement("article");
      card.className = selected ? "server server--on" : "server";
      card.addEventListener("click", function () {
        state.serverId = server.id;
        renderServers();
        renderProducts();
      });
      const top = document.createElement("div");
      top.className = "server__top";
      const name = document.createElement("h2");
      name.className = "server__name";
      name.textContent = server.name;
      const status = document.createElement("span");
      status.className = server.disabled ? "pill pill--off" : (selected ? "pill" : "pill pill--idle");
      status.textContent = server.disabled ? "Отключен" : (selected ? "Выбран" : "Сервер");
      top.append(name, status);

      const ip = document.createElement("p");
      ip.className = "server__ip";
      ip.textContent = server.disabled ? "Сервер временно отключен" : server.connect;
      const online = document.createElement("p");
      online.className = "server__online";
      const stateEl = document.createElement("span");
      stateEl.className = "server__state";
      const countEl = document.createElement("span");
      countEl.className = "server__count";
      if (!server.disabled && server.connect) {
        online.dataset.online = server.connect;
        stateEl.classList.add("server__state--wait");
        stateEl.textContent = "ONLINE";
        countEl.textContent = "…/250";
      } else {
        stateEl.classList.add("server__state--off");
        stateEl.textContent = "OFFLINE";
        countEl.textContent = "0/250";
      }
      online.append(stateEl, countEl);

      const button = document.createElement(server.disabled ? "button" : "a");
      button.className = server.disabled || !server.connect ? "connect connect--ghost" : "connect";
      button.textContent = server.disabled ? "Отключен" : "Подключиться";
      button.addEventListener("click", function (event) { event.stopPropagation(); });
      if (server.disabled) {
        button.type = "button";
        button.disabled = true;
      } else if (server.connect) {
        button.href = "steam://run/252490//+connect%20" + server.connect;
      }

      card.append(top, ip, online, button);
      els.serverList.append(card);

      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "tab";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.textContent = server.disabled ? server.name + " · отключен" : server.name;
      tab.addEventListener("click", function () {
        state.serverId = server.id;
        renderServers();
        renderProducts();
      });
      els.tabs.append(tab);
    });
  }

  function paintOnline(data) {
    document.querySelectorAll(".server__online").forEach(function (node) {
      if (!node.dataset.online) return;
      const stateEl = node.querySelector(".server__state");
      const countEl = node.querySelector(".server__count");
      const info = data[node.dataset.online];
      const live = info && info.players != null;
      stateEl.className = live ? "server__state server__state--on" : "server__state server__state--off";
      stateEl.textContent = live ? "ONLINE" : "OFFLINE";
      countEl.textContent = live ? info.players + "/" + (info.maxPlayers || 250) : "0/250";
    });
  }

  function refreshOnline() {
    fetch("/api/online", { headers: { "Accept": "application/json" } })
      .then(function (res) { if (!res.ok) throw new Error("offline"); return res.json(); })
      .then(function (data) {
        const info = data["77.91.89.20:20720"];
        if (!info || info.players == null) throw new Error("empty");
        paintOnline(data);
      })
      .catch(function () {
        const query = "https://api.battlemetrics.com/servers?filter[game]=rust&filter[search]=77.91.89.20";
        fetch(query, { headers: { "Accept": "application/json" } })
          .then(function (res) { return res.json(); })
          .then(function (body) {
            const list = body && body.data || [];
            const match = list.filter(function (item) {
              const attr = item.attributes || {};
              return attr.ip === "77.91.89.20" && String(attr.port) === "20720";
            })[0];
            if (!match) return;
            const attr = match.attributes;
            paintOnline({
              "77.91.89.20:20720": {
                players: attr.status === "online" ? attr.players : null,
                maxPlayers: attr.maxPlayers || 250
              }
            });
          })
          .catch(function () {});
      });
  }

  setInterval(refreshOnline, 20000);

  function renderCategories() {
    els.cats.replaceChildren();
    store.categories.forEach(function (category) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cat";
      button.setAttribute("aria-pressed", category.id === state.categoryId ? "true" : "false");
      button.textContent = category.id === 0 ? "Все" : category.name;
      button.addEventListener("click", function () {
        state.categoryId = category.id;
        renderCategories();
        renderProducts();
      });
      els.cats.append(button);
    });
  }

  function renderProducts() {
    const items = visibleProducts();
    els.grid.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "На этом сервере таких товаров нет.";
      els.grid.append(empty);
      return;
    }
    items.forEach(function (product) {
      const card = document.createElement("article");
      card.className = "card";

      const art = document.createElement("button");
      art.type = "button";
      art.className = "card__art";
      art.addEventListener("click", function () { openProduct(product.id); });

      const img = document.createElement("img");
      img.alt = product.name;
      img.src = product.img;
      img.addEventListener("error", function () {
        const fallback = document.createElement("div");
        fallback.className = "card__fallback";
        fallback.textContent = product.name;
        img.replaceWith(fallback);
      });

      const badges = document.createElement("div");
      badges.className = "card__badges";
      const price = document.createElement("span");
      price.className = "price";
      if (product.discount > 0) {
        const was = document.createElement("span");
        was.className = "was";
        was.textContent = formatMoney(product.price);
        price.append(was);
      }
      price.append(document.createTextNode(formatMoney(salePrice(product))));
      badges.append(price);
      if (product.discount > 0) {
        const discount = document.createElement("span");
        discount.className = "discount";
        discount.textContent = "–" + product.discount + "%";
        badges.append(discount);
      }
      art.append(img, badges);

      const title = document.createElement("h3");
      title.textContent = product.name;
      const meta = document.createElement("p");
      meta.className = "card__meta";
      meta.textContent = product.amount > 1 ? "× " + product.amount : "";

      const add = document.createElement("button");
      add.type = "button";
      add.className = "add";
      add.textContent = "В корзину";
      add.addEventListener("click", function () { addToCart(product.id); });

      card.append(art, title, meta, add);
      els.grid.append(card);
    });
  }

  function loadCart() {
    try {
      const raw = localStorage.getItem("rustwin-cart");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function saveCart() {
    localStorage.setItem("rustwin-cart", JSON.stringify(cart));
  }

  function addToCart(id) {
    const line = cart.find(function (item) { return item.id === id; });
    if (line) line.qty += 1;
    else cart.push({ id: id, qty: 1 });
    saveCart();
    renderCart();
    toast("Товар добавлен в корзину");
  }

  function renderCart() {
    const count = cart.reduce(function (sum, line) { return sum + line.qty; }, 0);
    els.count.textContent = String(count);
    els.count.dataset.empty = count ? "0" : "1";
    els.body.replaceChildren();
    let sum = 0;
    if (!cart.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Корзина пуста. Выбери товар в магазине RustWin 2.0.";
      els.body.append(empty);
    }
    cart.forEach(function (line) {
      const product = productById(line.id);
      if (!product) return;
      sum += salePrice(product) * line.qty;
      const row = document.createElement("div");
      row.className = "line";
      const img = document.createElement("img");
      img.alt = "";
      img.src = product.img;
      const info = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = product.name;
      const cost = document.createElement("div");
      cost.textContent = formatMoney(salePrice(product));
      info.append(title, cost);
      const qty = document.createElement("div");
      qty.className = "qty";
      const minus = document.createElement("button");
      minus.type = "button";
      minus.textContent = "−";
      minus.addEventListener("click", function () { changeQty(line.id, -1); });
      const value = document.createElement("span");
      value.textContent = String(line.qty);
      const plus = document.createElement("button");
      plus.type = "button";
      plus.textContent = "+";
      plus.addEventListener("click", function () { changeQty(line.id, 1); });
      qty.append(minus, value, plus);
      row.append(img, info, qty);
      els.body.append(row);
    });
    els.total.textContent = formatMoney(sum);
  }

  function changeQty(id, delta) {
    const line = cart.find(function (item) { return item.id === id; });
    if (!line) return;
    line.qty += delta;
    if (line.qty <= 0) cart.splice(cart.indexOf(line), 1);
    saveCart();
    renderCart();
  }

  function openProduct(id) {
    const product = productById(id);
    if (!product) return;
    state.productId = id;
    document.getElementById("modal-img").src = product.img;
    document.getElementById("modal-img").alt = product.name;
    document.getElementById("modal-title").textContent = product.name;
    const serverNames = store.servers
      .filter(function (server) { return onServer(product, server.id) && product.servers.length; })
      .map(function (server) { return server.name; });
    document.getElementById("modal-server").textContent = serverNames.length ? serverNames.join(" · ") : "RustWin 2.0";
    const about = document.getElementById("modal-about");
    const card = document.getElementById("modal-card");
    const privilege = privilegeFor(product);
    if (privilege) {
      card.classList.add("modal__card--priv");
      about.className = "privilege-view";
      about.innerHTML = privilege;
    } else {
      card.classList.remove("modal__card--priv");
      about.className = "modal__about";
      const amount = product.amount > 1 ? "Количество: " + product.amount + ". " : "";
      about.textContent = amount + (product.about || "Товар сервера RustWin 2.0.");
    }
    const price = document.getElementById("modal-price");
    price.replaceChildren();
    if (product.discount > 0) {
      const was = document.createElement("span");
      was.className = "was";
      was.textContent = formatMoney(product.price);
      price.append(was);
      const discount = document.createElement("span");
      discount.className = "discount";
      discount.textContent = "–" + product.discount + "%";
      price.append(discount);
    }
    const now = document.createElement("span");
    now.textContent = formatMoney(salePrice(product));
    price.append(now);
    els.modal.hidden = false;
  }

  function setupSlider() {
    const track = document.getElementById("slides");
    const slides = track.children.length;
    const dots = document.getElementById("dots");
    function paint() {
      track.style.transform = "translateX(" + (-state.slide * 100) + "%)";
      dots.querySelectorAll("button").forEach(function (dot, index) {
        dot.setAttribute("aria-current", index === state.slide ? "true" : "false");
      });
    }
    for (let i = 0; i < slides; i += 1) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.setAttribute("aria-label", "Слайд " + (i + 1));
      dot.addEventListener("click", function () {
        state.slide = i;
        paint();
      });
      dots.append(dot);
    }
    function move(step) {
      state.slide = (state.slide + step + slides) % slides;
      paint();
    }
    document.getElementById("slide-prev").addEventListener("click", function () { move(-1); });
    document.getElementById("slide-next").addEventListener("click", function () { move(1); });
    paint();
    setInterval(function () { move(1); }, 7000);
  }

  function bindChrome() {
    els.search.addEventListener("input", function () {
      state.query = els.search.value;
      renderProducts();
    });
    document.getElementById("open-cart").addEventListener("click", function () {
      els.drawer.setAttribute("aria-hidden", "false");
    });
    document.getElementById("pay").addEventListener("click", payCart);
    document.getElementById("close-cart").addEventListener("click", closeCart);
    els.drawer.addEventListener("click", function (event) {
      if (event.target === els.drawer) closeCart();
    });
    document.getElementById("modal-close").addEventListener("click", function () {
      els.modal.hidden = true;
    });
    document.getElementById("modal-add").addEventListener("click", function () {
      if (state.productId) addToCart(state.productId);
    });
    els.modal.addEventListener("click", function (event) {
      if (event.target === els.modal) els.modal.hidden = true;
    });
    document.getElementById("legal-close").addEventListener("click", function () {
      els.legal.hidden = true;
    });
    els.legal.addEventListener("click", function (event) {
      if (event.target === els.legal) els.legal.hidden = true;
    });
    const promo = document.getElementById("promo");
    const promoInput = document.getElementById("promo-input");
    const promoMsg = document.getElementById("promo-msg");
    document.getElementById("copy-link").addEventListener("click", function () {
      const link = publicShopUrl;
      const done = function () { toast("Ссылка скопирована"); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done).catch(function () { done(); });
      } else {
        done();
      }
    });
    document.getElementById("open-promo").addEventListener("click", function () {
      promo.hidden = false;
      promoInput.focus();
    });
    document.getElementById("promo-close").addEventListener("click", function () {
      promo.hidden = true;
    });
    promo.addEventListener("click", function (event) {
      if (event.target === promo) promo.hidden = true;
    });
    document.getElementById("promo-form").addEventListener("submit", function (event) {
      event.preventDefault();
      applyPromo(promoInput.value.trim(), promoMsg);
    });
    document.getElementById("open-refund").addEventListener("click", function () {
      openLegal("Условия возврата", [
        "Покупка оформляется в этом магазине. После оплаты товар выдаётся на выбранный сервер, когда ты заходишь в игру через тот же Steam-аккаунт.",
        "Если предмет не пришёл, напиши в поддержку Discord и укажи номер платежа. Возврат возможен, пока товар не был выдан на сервере.",
        "Выданный донат, привилегия и расходники возврату не подлежат."
      ]);
    });
    document.getElementById("open-terms").addEventListener("click", function () {
      openLegal("Пользовательское соглашение", [
        "Покупка оформляется в этом магазине после входа через Steam. Товар приходит в игровую корзину на выбранный сервер.",
        "Покупая товар, ты получаешь игровую услугу или предмет на серверах X20–X50 и x1000000. Это не перевод денег другому игроку и не ставка.",
        "Один товар привязан к серверу, который указан в карточке. Перед оплатой проверь, что выбран нужный сервер."
      ]);
    });
    document.getElementById("open-privacy").addEventListener("click", function () {
      openLegal("Политика конфиденциальности", [
        "Корзина до оплаты хранится в браузере. Пароль Steam этот сайт не спрашивает: вход открывается на странице Steam.",
        "Оплата списывает баланс магазина. Пополнение баланса открывает платёжную страницу."
      ]);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      closeCart();
      els.modal.hidden = true;
      els.legal.hidden = true;
      document.getElementById("promo").hidden = true;
      document.getElementById("balance").hidden = true;
    });
    bindBalance();
  }

  function bonusFor(amount) {
    if (amount >= 1000) return 500;
    if (amount >= 500) return 150;
    if (amount >= 200) return 50;
    if (amount >= 100) return 20;
    return 0;
  }

  function bindBalance() {
    const modal = document.getElementById("balance");
    const input = document.getElementById("balance-input");
    const bonus = document.getElementById("balance-bonus");
    const presets = document.getElementById("balance-presets");
    function paintBonus() {
      const amount = Math.round(Number(input.value));
      const extra = bonusFor(amount);
      presets.querySelectorAll("button").forEach(function (button) {
        button.setAttribute("aria-pressed", Number(button.dataset.amount) === amount ? "true" : "false");
      });
      bonus.textContent = extra ? "Бонус к этой сумме: +" + extra + " ₽" : "Бонус начинается от 100 ₽";
    }
    document.getElementById("open-balance").addEventListener("click", function () {
      modal.hidden = false;
      document.getElementById("balance-submit").disabled = false;
      paintBonus();
      input.focus();
    });
    document.getElementById("balance-close").addEventListener("click", function () {
      modal.hidden = true;
    });
    modal.addEventListener("click", function (event) {
      if (event.target === modal) modal.hidden = true;
    });
    presets.addEventListener("click", function (event) {
      const button = event.target.closest("button");
      if (!button) return;
      input.value = button.dataset.amount;
      paintBonus();
    });
    input.addEventListener("input", paintBonus);
    document.getElementById("balance-form").addEventListener("submit", function (event) {
      event.preventDefault();
      const amount = Math.round(Number(input.value));
      if (!amount || amount < 1) {
        bonus.textContent = "Введи сумму от 1 ₽";
        return;
      }
      if (!currentPlayer) {
        toast("Сначала войди через Steam");
        window.location.href = loginUrl;
        return;
      }
      const payUrl = "/api/v1/player.donate?amount=" + amount;
      const pay = window.open(payUrl, "rustwin-pay");
      if (!pay) {
        window.location.href = payUrl;
        return;
      }
      const watch = setInterval(function () {
        if (pay.closed) {
          clearInterval(watch);
          loadPlayer();
          return;
        }
        try {
          if (pay.location.host === location.host) {
            clearInterval(watch);
            pay.close();
            window.focus();
            loadPlayer();
          }
        } catch (e) {}
      }, 400);
    });
    paintBonus();
  }

  function applyPromo(code, msg) {
    if (!code) {
      msg.textContent = "Введи промокод.";
      return;
    }
    msg.textContent = "Проверяю промокод…";
    fetch("/api/v1/player.usePromoCode", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ promocode: code })
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (data && data.result === "success") {
        const lines = data.messages || data.message;
        msg.textContent = Array.isArray(lines) ? lines.join(" ") : (lines || "Промокод активирован.");
        return;
      }
      if (data && data.logged === false) {
        msg.textContent = "Сначала нажми «Войти через Steam». Промокод применяется к этому аккаунту.";
        return;
      }
      msg.textContent = (data && data.message) ? data.message : "Промокод не принят.";
    }).catch(function () {
      msg.textContent = "Сначала нажми «Войти через Steam». После входа открой «Профиль» и активируй этот промокод.";
    });
  }

  function closeCart() {
    els.drawer.setAttribute("aria-hidden", "true");
  }

  function openLegal(title, paragraphs) {
    document.getElementById("legal-title").textContent = title;
    const body = document.getElementById("legal-body");
    body.className = "legal-copy";
    body.replaceChildren();
    paragraphs.forEach(function (text) {
      const p = document.createElement("p");
      p.textContent = text;
      body.append(p);
    });
    els.legal.hidden = false;
  }

  let toastTimer = 0;
  function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove("show"); }, 1600);
  }
})();
