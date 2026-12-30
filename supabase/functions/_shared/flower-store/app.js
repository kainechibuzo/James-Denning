(function() {
  var endpoint = "/functions/v1/jd-site";
  var slug = "bloom-blossom";
  var session = "";

  var productGrid = document.getElementById("product-grid");
  var products = [
    { id: "p1", name: "Giant Kola Nut", price: "2500", description: "Large, fresh giant kola nuts harvested from premium farms. Ideal for chewing, traditional ceremonies and gifting.", category: "giant", status: "active" },
    { id: "p2", name: "Bitter Kola", price: "1800", description: "Authentic bitter kola nuts known for their distinctive sharp flavour and traditional uses.", category: "bitter", status: "active" },
    { id: "p3", name="Luxury Rose Bouquet", price: "12000", description: "A dozen premium red roses, hand-arranged with eucalyptus and baby's breath. Perfect for anniversaries and romantic gestures.", category: "flowers", status: "active" },
    { id: "p4", name="Mixed Flower Basket", price: "8500", description: "A seasonal mix of lilies, carnations, and alstroemeria in a woven basket. Ideal for birthdays and get-well wishes.", category: "flowers", status: "active" },
    { id: "p5", name="Corporate Floral Arrangement", price: "15000", description: "Professional floral arrangement for offices and corporate events. Sophisticated, understated, and long-lasting.", category: "corporate", status: "active" },
    { id: "p6", name="Wedding Flower Package", price: "50000", description: "Complete wedding floral package including bridal bouquet, boutonnieres, and ceremony arrangements. Consultation included.", category: "wedding", status: "active" }
  ];

  function money(amount) {
    return "₦" + Number(amount || 0).toLocaleString("en-NG");
  }

  function renderProducts() {
    if (!productGrid) return;
    productGrid.innerHTML = products.map(function(p) {
      return '<article class="product-card">' +
        '<span class="product-badge">' + p.category + '</span>' +
        '<h3>' + p.name + '</h3>' +
        '<div class="product-price">' + money(p.price) + ' <span>/unit</span></div>' +
        '<p>' + p.description + '</p>' +
        '<div class="product-actions">' +
        '<button class="add" data-id="' + p.id + '" data-name="' + p.name + '" data-price="' + p.price + '">Add to Order</button>' +
        '<button class="login" data-id="' + p.id + '" data-name="' + p.name + '" data-price="' + p.price + '">Sign In to Order</button>' +
        '</div>' +
        '</article>';
    }).join("");

    productGrid.querySelectorAll("button").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var id = btn.dataset.id;
        var name = btn.dataset.name;
        var price = btn.dataset.price;
        if (btn.classList.contains("login")) { showAuthPanel(name, price); return; }
        if (!session) { showAuthPanel(name, price); return; }
        createOrder(id, name, price);
      });
    });
  }

  var authPanel = null;
  function showAuthPanel(name, price) {
    if (authPanel) authPanel.remove();
    authPanel = document.createElement("div");
    authPanel.style.position = "fixed";
    authPanel.style.top = "0"; authPanel.style.left = "0";
    authPanel.style.width = "100%"; authPanel.style.height = "100%";
    authPanel.style.background = "rgba(0,0,0,0.5)";
    authPanel.style.display = "flex";
    authPanel.style.alignItems = "center";
    authPanel.style.justifyContent = "center";
    authPanel.style.zIndex = "1000";
    authPanel.innerHTML =
      '<div style="background:#fff;padding:28px;border-radius:16px;max-width:420px;width:90%;box-shadow:0 20px 60px -15px rgba(0,0,0,0.35);">' +
      '<h3 style="margin-bottom:16px;">Sign in to place your order</h3>' +
      '<p style="margin-bottom:16px;color:#6b6768;font-size:14px;">You will order: <strong>' + name + '</strong> — ' + money(price) + '</p>' +
      '<form id="auth-form" style="display:grid;gap:12px;">' +
      '<div style="display:flex;gap:8px;">' +
      '<button type="button" id="auth-signin" class="cta primary" style="flex:1;">Sign In</button>' +
      '<button type="button" id="auth-signup" class="cta outline" style="flex:1;">Create Account</button>' +
      '</div>' +
      '<div id="auth-fields" style="display:none;margin-top:12px;">' +
      '<label>Email<input name="email" type="email" required style="width:100%;padding:10px 12px;border:1px solid #e8e3d9;border-radius:10px;"></label>' +
      '<label>Password<input name="password" type="password" required style="width:100%;padding:10px 12px;border:1px solid #e8e3d9;border-radius:10px;"></label>' +
      '<label>Name<input name="name" type="text" style="width:100%;padding:10px 12px;border:1px solid #e8e3d9;border-radius:10px;"></label>' +
      '</div>' +
      '<button type="submit" id="auth-submit" class="cta primary" style="margin-top:12px;">Continue</button>' +
      '<button type="button" id="auth-cancel" style="margin-top:8px;background:none;border:none;color:#6b6768;cursor:pointer;">Cancel</button>' +
      '</form>' +
      '</div>';

    var fields = authPanel.querySelector("#auth-fields");
    var signinBtn = authPanel.querySelector("#auth-signin");
    var signupBtn = authPanel.querySelector("#auth-signup");
    var submitBtn = authPanel.querySelector("#auth-submit");
    var cancelBtn = authPanel.querySelector("#auth-cancel");
    var form = authPanel.querySelector("#auth-form");
    var mode = "signin";

    signinBtn.addEventListener("click", function() { mode = "signin"; fields.style.display = "none"; signinBtn.classList.add("primary"); signupBtn.classList.remove("primary"); });
    signupBtn.addEventListener("click", function() { mode = "signup"; fields.style.display = "grid"; signupBtn.classList.add("primary"); signinBtn.classList.remove("primary"); });
    cancelBtn.addEventListener("click", function() { authPanel.remove(); authPanel = null; });

    form.addEventListener("submit", function(e) {
      e.preventDefault();
      var fd = new FormData(form);
      var email = fd.get("email");
      var password = fd.get("password");
      var name = fd.get("name");
      var op = mode === "signup" ? "signup" : "signin";
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "app-auth", slug: slug, op: op, email: email, password: password, name: name }),
      }).then(function(r) { return r.json(); }).then(function(data) {
        if (data.ok && data.session) {
          session = data.session;
          authPanel.remove();
          authPanel = null;
          createOrder(id, name, price);
        } else {
          alert(data.error || "Sign in failed. Please try again.");
        }
      });
    });

    document.body.appendChild(authPanel);
  }

  async function api(op, table, data) {
    var body = { action: "app", slug: slug, op: op, session: session };
    if (data) body.data = data;
    var res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    var json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || "Request failed");
    return json;
  }

  async function createOrder(productId, productName, price) {
    try {
      var result = await api("add", "orders", {
        product_id: productId,
        product_name: productName,
        quantity: "1",
        unit_price: price,
        total: price,
        customer: "",
        customer_email: "",
        status: "pending",
      });
      showConfirmation(result.row || result.data);
    } catch (err) {
      alert(err.message || "Could not place order. Please try again.");
    }
  }

  function showConfirmation(order) {
    if (authPanel) authPanel.remove();
    authPanel = document.createElement("div");
    authPanel.style.position = "fixed";
    authPanel.style.top = "0"; authPanel.style.left = "0";
    authPanel.style.width = "100%"; authPanel.style.height = "100%";
    authPanel.style.background = "rgba(0,0,0,0.5)";
    authPanel.style.display = "flex";
    authPanel.style.alignItems = "center";
    authPanel.style.justifyContent = "center";
    authPanel.style.zIndex = "1000";
    authPanel.innerHTML =
      '<div style="background:#fff;padding:28px;border-radius:16px;max-width:420px;width:90%;text-align:center;box-shadow:0 20px 60px -15px rgba(0,0,0,0.35);">' +
      '<div style="font-size:48px;margin-bottom:12px;">&#10003;</div>' +
      '<h3 style="margin-bottom:8px;">Order Placed</h3>' +
      '<p style="color:#6b6768;margin-bottom:16px;">Your order for <strong>' + order.product_name + '</strong> has been received.</p>' +
      '<p style="color:#6b6768;font-size:14px;margin-bottom:20px;">Status: <strong>' + order.status + '</strong>. We will confirm payment and delivery shortly.</p>' +
      '<button id="order-close" class="cta primary">Done</button>' +
      '</div>';
    authPanel.querySelector("#order-close").addEventListener("click", function() {
      authPanel.remove();
      authPanel = null;
    });
    document.body.appendChild(authPanel);
  }

  document.querySelectorAll("form[data-jd-form]").forEach(function(form) {
    form.addEventListener("submit", function(e) {
      e.preventDefault();
      var fd = new FormData(form);
      var data = {};
      fd.forEach(function(v, k) { data[k] = v; });
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lead", slug: slug, data: data }),
      }).then(function() {
        form.innerHTML = '<p style="color:var(--accent-dark);font-weight:600;">Thanks! Your message has been saved and we will get back to you.</p>';
      });
    });
  });

  renderProducts();
})();