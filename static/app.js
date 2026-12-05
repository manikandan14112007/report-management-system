const state = {
  token: localStorage.getItem("rm_token") || null,
  user: null,
  platforms: [],
  selectedPlatforms: new Set(),
  draftCommon: {
    mobile_no: "",
    complaint_date: new Date().toISOString().slice(0, 10),
  },
  draftItems: {}, // keyed by platform id
  responseTier: "normal",
  paymentMethod: "",
  paymentRef: "",
  complaints: [],
  editingComplaint: null,
  editFiles: {
    photo_data_url: null,
    photo_file_name: null,
    bill_data_url: null,
    bill_file_name: null,
  },
  summary: { total_complaints: 0, company_visited: 0 },
  payments: [],
};

const ALL_VIEWS = [
  "viewAuth",
  "viewHome",
  "viewComplaintForm",
  "viewResponseTier",
  "viewThankYou",
  "viewDashboard",
  "viewEditComplaint",
  "viewManager",
];

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showBanner(id, message, type = "error") {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.className = `alert-banner alert-${type}`;
  el.classList.remove("hidden");
}

function hideBanner(id) {
  const el = $(id);
  if (el) el.classList.add("hidden");
}

function clearValidationErrors(scope = document) {
  scope.querySelectorAll(".error-text").forEach((el) => {
    el.textContent = "";
  });
  scope.querySelectorAll(".invalid").forEach((el) => {
    el.classList.remove("invalid");
  });
}

function setFieldError(errorId, inputEl, message) {
  const errEl = $(errorId);
  if (errEl) errEl.textContent = message;
  if (inputEl) inputEl.classList.add("invalid");
}

async function apiFetch(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const resp = await fetch(url, { ...options, headers });
  let data = {};
  try {
    data = await resp.json();
  } catch {
    data = {};
  }
  if (!resp.ok) {
    if (resp.status === 401 && state.token) {
      logoutLocal();
    }
    const err = new Error(data.detail || data.message || "Request failed.");
    err.status = resp.status;
    err.errors = data.errors || null;
    throw err;
  }
  return data;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read selected file."));
    reader.readAsDataURL(file);
  });
}

function validateEmailClient(email) {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email.trim());
}

function validateMobileClient(mobile) {
  return /^[6-9]\d{9}$/.test(mobile.trim());
}

function switchView(viewId) {
  ALL_VIEWS.forEach((id) => {
    const el = $(id);
    if (el) el.classList.toggle("hidden", id !== viewId);
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => btn.classList.remove("active"));
  if (viewId === "viewHome") $("navHomeBtn")?.classList.add("active");
  if (viewId === "viewDashboard" || viewId === "viewEditComplaint") {
    $("navDashboardBtn")?.classList.add("active");
  }
  if (viewId === "viewManager") $("navManagerBtn")?.classList.add("active");

  const showFab =
    state.user &&
    state.user.role === "customer" &&
    !["viewAuth", "viewComplaintForm", "viewResponseTier"].includes(viewId);
  $("fabNewComplaintBtn").classList.toggle("hidden", !showFab);

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateTopBarForUser() {
  const loggedIn = Boolean(state.user);
  $("guestAccountPill").classList.toggle("hidden", loggedIn);
  $("profileWrapper").classList.toggle("hidden", !loggedIn);
  $("mainNavLinks").classList.toggle("hidden", !loggedIn);

  if (!loggedIn) {
    return;
  }

  const isManager = state.user.role === "manager";
  $("navHomeBtn").classList.toggle("hidden", isManager);
  $("navDashboardBtn").classList.toggle("hidden", isManager);
  $("navManagerBtn").classList.toggle("hidden", !isManager);

  const initials = state.user.full_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  $("profileAvatarInitials").textContent = initials || "U";
  $("profileHeaderName").textContent = state.user.full_name;
  $("profileHeaderRole").textContent = isManager
    ? `${(state.user.platform_code || "").toUpperCase()} Manager`
    : "Customer Account";

  $("ddFullName").textContent = state.user.full_name;
  $("ddEmail").textContent = state.user.email;
  $("ddMobile").textContent = `+91 ${state.user.mobile}`;

  if (isManager && state.user.manager_badge_id) {
    $("ddBadgeLine").textContent = `Official ID: ${state.user.manager_badge_id}`;
    $("ddBadgeLine").classList.remove("hidden");
  } else {
    $("ddBadgeLine").classList.add("hidden");
  }

  $("ddTotalCount").textContent = state.summary.total_complaints ?? 0;
  $("ddVisitedCount").textContent = state.summary.company_visited ?? 0;
  $("ddPaymentsBtn").classList.toggle("hidden", isManager);
}

function logoutLocal() {
  state.token = null;
  state.user = null;
  state.complaints = [];
  state.selectedPlatforms.clear();
  state.draftItems = {};
  localStorage.removeItem("rm_token");
  $("profileDropdown").classList.add("hidden");
  updateTopBarForUser();
  switchView("viewAuth");
}

async function refreshAccountAndPlatforms() {
  const platResp = await apiFetch("/api/platforms");
  state.platforms = platResp.platforms || [];

  if (state.token) {
    const meResp = await apiFetch("/api/me");
    state.user = meResp.user;
    state.summary = meResp.summary || { total_complaints: 0, company_visited: 0 };
    state.payments = meResp.payments || [];
    if (!state.draftCommon.mobile_no) {
      state.draftCommon.mobile_no = state.user.mobile || "";
    }
  }
  updateTopBarForUser();
}

/* ---------------- AUTH (LOGIN / REGISTER) ---------------- */
function setAuthMode(mode) {
  const isLogin = mode === "login";
  $("tabLoginBtn").classList.toggle("active", isLogin);
  $("tabRegisterBtn").classList.toggle("active", !isLogin);
  $("loginForm").classList.toggle("hidden", !isLogin);
  $("registerForm").classList.toggle("hidden", isLogin);
  hideBanner("authBanner");
  clearValidationErrors($("viewAuth"));
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  clearValidationErrors($("loginForm"));
  hideBanner("authBanner");

  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;
  let hasError = false;

  if (!validateEmailClient(email)) {
    setFieldError("err_login_email", $("loginEmail"), "Enter a valid registered email address.");
    hasError = true;
  }
  if (!password.trim()) {
    setFieldError("err_login_password", $("loginPassword"), "Password is required.");
    hasError = true;
  }
  if (hasError) {
    showBanner("authBanner", "Please fix the validation errors before logging in.");
    return;
  }

  try {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    state.token = res.token;
    state.user = res.user;
    localStorage.setItem("rm_token", res.token);
    await enterAuthenticatedWorkspace();
  } catch (err) {
    if (err.errors) {
      if (err.errors.email) setFieldError("err_login_email", $("loginEmail"), err.errors.email);
      if (err.errors.password) setFieldError("err_login_password", $("loginPassword"), err.errors.password);
    }
    showBanner("authBanner", err.message);
  }
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  clearValidationErrors($("registerForm"));
  hideBanner("authBanner");

  const payload = {
    full_name: $("regName").value.trim(),
    email: $("regEmail").value.trim(),
    mobile: $("regMobile").value.trim(),
    role: $("regRole").value,
    platform_code: $("regRole").value === "manager" ? $("regPlatform").value : null,
    password: $("regPassword").value,
    confirm_password: $("regConfirmPassword").value,
  };

  let hasError = false;
  if (payload.full_name.length < 3) {
    setFieldError("err_reg_full_name", $("regName"), "Full name must be at least 3 characters.");
    hasError = true;
  }
  if (!validateEmailClient(payload.email)) {
    setFieldError("err_reg_email", $("regEmail"), "Enter a valid email address (e.g. name@example.com).");
    hasError = true;
  }
  if (!validateMobileClient(payload.mobile)) {
    setFieldError("err_reg_mobile", $("regMobile"), "Enter a valid 10-digit mobile number starting with 6-9.");
    hasError = true;
  }
  if (payload.role === "manager" && !payload.platform_code) {
    setFieldError("err_reg_platform_code", $("regPlatform"), "Select which shopping platform you manage.");
    hasError = true;
  }
  if (payload.password.length < 6) {
    setFieldError("err_reg_password", $("regPassword"), "Password must be at least 6 characters.");
    hasError = true;
  }
  if (payload.password !== payload.confirm_password) {
    setFieldError("err_reg_confirm_password", $("regConfirmPassword"), "Passwords do not match.");
    hasError = true;
  }

  if (hasError) {
    showBanner("authBanner", "All registration fields must be valid before creating your account.");
    return;
  }

  try {
    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    state.token = res.token;
    state.user = res.user;
    localStorage.setItem("rm_token", res.token);
    await enterAuthenticatedWorkspace();
  } catch (err) {
    if (err.errors) {
      const map = {
        full_name: ["err_reg_full_name", $("regName")],
        email: ["err_reg_email", $("regEmail")],
        mobile: ["err_reg_mobile", $("regMobile")],
        role: ["err_reg_role", $("regRole")],
        platform_code: ["err_reg_platform_code", $("regPlatform")],
        password: ["err_reg_password", $("regPassword")],
        confirm_password: ["err_reg_confirm_password", $("regConfirmPassword")],
      };
      Object.entries(err.errors).forEach(([k, msg]) => {
        if (map[k]) setFieldError(map[k][0], map[k][1], msg);
      });
    }
    showBanner("authBanner", err.message);
  }
}

async function enterAuthenticatedWorkspace() {
  await refreshAccountAndPlatforms();
  await loadSupportMessages();

  if (state.user.role === "manager") {
    await loadManagerPortal();
    switchView("viewManager");
  } else {
    state.draftCommon.mobile_no = state.user.mobile || "";
    renderPlatformCards();
    switchView("viewHome");
  }
}

/* ---------------- HOME PAGE & MULTI-PLATFORM SELECTION ---------------- */
function renderPlatformCards() {
  const grid = $("platformGrid");
  grid.innerHTML = "";

  state.platforms.forEach((p) => {
    const isSelected = state.selectedPlatforms.has(p.id);
    const card = document.createElement("div");
    card.className = `platform-card ${isSelected ? "selected" : ""}`;
    card.innerHTML = `
      <div class="platform-card-top">
        <span class="platform-logo-pill" style="color:${p.accent};background:${p.bg};border-color:${p.border};">
          ${escapeHtml(p.name.toUpperCase())}
        </span>
        <span class="check-circle">${isSelected ? "&#10003;" : ""}</span>
      </div>
      <h3>${escapeHtml(p.name)}</h3>
      <div class="tagline">${escapeHtml(p.tagline)}</div>
      <div class="platform-stats-row">
        <span>Reports: <b>${p.total_complaints}</b></span>
        <span>Visited: <b>${p.visited_count}</b></span>
        <span>Resolved: <b>${p.resolved_count}</b></span>
      </div>
    `;
    card.addEventListener("click", () => {
      if (state.selectedPlatforms.has(p.id)) {
        state.selectedPlatforms.delete(p.id);
      } else {
        state.selectedPlatforms.add(p.id);
      }
      hideBanner("platformSelectionError");
      renderPlatformCards();
    });
    grid.appendChild(card);
  });

  const selectedList = state.platforms.filter((p) => state.selectedPlatforms.has(p.id));
  $("selectedCountLabel").textContent = `${selectedList.length} platform${selectedList.length === 1 ? "" : "s"} selected`;
  $("selectedNamesLabel").textContent = selectedList.length
    ? `Selected: ${selectedList.map((p) => p.name).join(", ")}`
    : "Select one or more online shopping platforms (even all at once) to continue.";
}

function getOrInitDraftItem(platformId) {
  if (!state.draftItems[platformId]) {
    state.draftItems[platformId] = {
      platform: platformId,
      order_id: "",
      product_name: "",
      order_date: "",
      issue_type: "",
      app_response_status: "",
      description: "",
      bill_invoice_no: "",
      photo_data_url: "",
      photo_file_name: "",
      bill_data_url: "",
      bill_file_name: "",
    };
  }
  return state.draftItems[platformId];
}

function buildMultiPlatformForm() {
  clearValidationErrors($("viewComplaintForm"));
  hideBanner("complaintFormBanner");

  $("commonMobileNo").value = state.draftCommon.mobile_no || state.user?.mobile || "";
  $("commonComplaintDate").value =
    state.draftCommon.complaint_date || new Date().toISOString().slice(0, 10);

  const container = $("perPlatformFormsContainer");
  container.innerHTML = "";

  const selected = state.platforms.filter((p) => state.selectedPlatforms.has(p.id));
  selected.forEach((plat, idx) => {
    const item = getOrInitDraftItem(plat.id);
    const block = document.createElement("div");
    block.className = "platform-form-block";
    block.dataset.platform = plat.id;

    const copyBtnHtml =
      idx > 0
        ? `<button type="button" class="btn btn-secondary btn-sm copy-first-btn" data-target="${plat.id}">Copy common issue &amp; dates from ${escapeHtml(selected[0].name)}</button>`
        : "";

    block.innerHTML = `
      <div class="platform-form-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="platform-logo-pill" style="color:${plat.accent};background:${plat.bg};border-color:${plat.border};">
            ${escapeHtml(plat.name)}
          </span>
          <strong style="font-size:15px;">${escapeHtml(plat.name)} Complaint Details</strong>
        </div>
        ${copyBtnHtml}
      </div>

      <div class="form-grid">
        <div class="form-group">
          <label>Order ID <span class="req-star">*</span></label>
          <input type="text" class="form-control pf-order-id" data-plat="${plat.id}" value="${escapeHtml(item.order_id)}" placeholder="e.g. OD-402-991234" />
          <span class="error-text" id="err_pf_${plat.id}_order_id"></span>
        </div>

        <div class="form-group">
          <label>Product Name <span class="req-star">*</span></label>
          <input type="text" class="form-control pf-product-name" data-plat="${plat.id}" value="${escapeHtml(item.product_name)}" placeholder="Ordered item name" />
          <span class="error-text" id="err_pf_${plat.id}_product_name"></span>
        </div>

        <div class="form-group">
          <label>Order / Delivery Date <span class="req-star">*</span></label>
          <input type="date" class="form-control pf-order-date" data-plat="${plat.id}" value="${escapeHtml(item.order_date)}" />
          <span class="error-text" id="err_pf_${plat.id}_order_date"></span>
        </div>

        <div class="form-group">
          <label>Bill / Invoice Number <span class="req-star">*</span></label>
          <input type="text" class="form-control pf-bill-no" data-plat="${plat.id}" value="${escapeHtml(item.bill_invoice_no)}" placeholder="e.g. INV-88412" />
          <span class="error-text" id="err_pf_${plat.id}_bill_no"></span>
        </div>

        <div class="form-group">
          <label>Product Issue Type <span class="req-star">*</span></label>
          <select class="form-control pf-issue-type" data-plat="${plat.id}">
            <option value="">-- Select Issue --</option>
            <option value="Wrong Product Delivered" ${item.issue_type === "Wrong Product Delivered" ? "selected" : ""}>Wrong Product Delivered</option>
            <option value="Defective / Damaged Product" ${item.issue_type === "Defective / Damaged Product" ? "selected" : ""}>Defective / Damaged Product</option>
            <option value="Missing Item / Accessories" ${item.issue_type === "Missing Item / Accessories" ? "selected" : ""}>Missing Item / Accessories</option>
            <option value="Fake / Counterfeit Product" ${item.issue_type === "Fake / Counterfeit Product" ? "selected" : ""}>Fake / Counterfeit Product</option>
            <option value="Empty Box Delivered" ${item.issue_type === "Empty Box Delivered" ? "selected" : ""}>Empty Box Delivered</option>
          </select>
          <span class="error-text" id="err_pf_${plat.id}_issue_type"></span>
        </div>

        <div class="form-group">
          <label>What Did the Shopping App Do? <span class="req-star">*</span></label>
          <select class="form-control pf-app-status" data-plat="${plat.id}">
            <option value="">-- Select App Response --</option>
            <option value="Declined by App" ${item.app_response_status === "Declined by App" ? "selected" : ""}>Declined by App</option>
            <option value="Ignored / No Reply" ${item.app_response_status === "Ignored / No Reply" ? "selected" : ""}>Ignored / No Reply</option>
            <option value="Delayed Beyond Return Window" ${item.app_response_status === "Delayed Beyond Return Window" ? "selected" : ""}>Delayed Beyond Return Window</option>
            <option value="Not Reported on App Yet" ${item.app_response_status === "Not Reported on App Yet" ? "selected" : ""}>Not Reported on App Yet</option>
          </select>
          <span class="error-text" id="err_pf_${plat.id}_app_status"></span>
        </div>

        <div class="form-group full">
          <label>Complaint Details (Expected vs. Received) <span class="req-star">*</span></label>
          <textarea class="form-control pf-description" data-plat="${plat.id}" placeholder="Explain clearly what you ordered and what wrong/defective item arrived...">${escapeHtml(item.description)}</textarea>
          <span class="error-text" id="err_pf_${plat.id}_description"></span>
        </div>

        <div class="form-group">
          <label>Photo Evidence (JPG / PNG / WEBP) <span class="req-star">*</span></label>
          <div class="file-upload-box" id="box_pf_${plat.id}_photo">
            <input type="file" class="pf-photo-input" data-plat="${plat.id}" accept=".jpg,.jpeg,.png,.webp,.svg" />
            <div class="file-preview-tag" id="prev_pf_${plat.id}_photo">
              ${item.photo_file_name ? `&#10003; Uploaded: ${escapeHtml(item.photo_file_name)}` : ""}
            </div>
          </div>
          <span class="error-text" id="err_pf_${plat.id}_photo"></span>
        </div>

        <div class="form-group">
          <label>Bill Invoice Upload (PDF / JPG / PNG) <span class="req-star">*</span></label>
          <div class="file-upload-box" id="box_pf_${plat.id}_bill">
            <input type="file" class="pf-bill-input" data-plat="${plat.id}" accept=".pdf,.jpg,.jpeg,.png,.webp,.svg" />
            <div class="file-preview-tag" id="prev_pf_${plat.id}_bill">
              ${item.bill_file_name ? `&#10003; Uploaded: ${escapeHtml(item.bill_file_name)}` : ""}
            </div>
          </div>
          <span class="error-text" id="err_pf_${plat.id}_bill"></span>
        </div>
      </div>
    `;
    container.appendChild(block);
  });

  bindPlatformFormListeners();
}

function syncFormInputsToDraft() {
  state.draftCommon.mobile_no = $("commonMobileNo").value.trim();
  state.draftCommon.complaint_date = $("commonComplaintDate").value.trim();

  state.platforms
    .filter((p) => state.selectedPlatforms.has(p.id))
    .forEach((plat) => {
      const item = getOrInitDraftItem(plat.id);
      const ord = document.querySelector(`.pf-order-id[data-plat="${plat.id}"]`);
      if (!ord) return;
      item.order_id = ord.value.trim();
      item.product_name = document.querySelector(`.pf-product-name[data-plat="${plat.id}"]`).value.trim();
      item.order_date = document.querySelector(`.pf-order-date[data-plat="${plat.id}"]`).value.trim();
      item.bill_invoice_no = document.querySelector(`.pf-bill-no[data-plat="${plat.id}"]`).value.trim();
      item.issue_type = document.querySelector(`.pf-issue-type[data-plat="${plat.id}"]`).value;
      item.app_response_status = document.querySelector(`.pf-app-status[data-plat="${plat.id}"]`).value;
      item.description = document.querySelector(`.pf-description[data-plat="${plat.id}"]`).value.trim();
    });
}

function bindPlatformFormListeners() {
  document.querySelectorAll(".pf-photo-input").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const platId = e.target.dataset.plat;
      const file = e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const item = getOrInitDraftItem(platId);
        item.photo_data_url = dataUrl;
        item.photo_file_name = file.name;
        $(`prev_pf_${platId}_photo`).innerHTML = `
          <img src="${dataUrl}" class="thumb-preview" alt="Preview" />
          <span>&#10003; ${escapeHtml(file.name)}</span>
        `;
        $(`err_pf_${platId}_photo`).textContent = "";
        $(`box_pf_${platId}_photo`).classList.remove("invalid");
      } catch (err) {
        setFieldError(`err_pf_${platId}_photo`, $(`box_pf_${platId}_photo`), err.message);
      }
    });
  });

  document.querySelectorAll(".pf-bill-input").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const platId = e.target.dataset.plat;
      const file = e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const item = getOrInitDraftItem(platId);
        item.bill_data_url = dataUrl;
        item.bill_file_name = file.name;
        $(`prev_pf_${platId}_bill`).textContent = `✓ Attached: ${file.name}`;
        $(`err_pf_${platId}_bill`).textContent = "";
        $(`box_pf_${platId}_bill`).classList.remove("invalid");
      } catch (err) {
        setFieldError(`err_pf_${platId}_bill`, $(`box_pf_${platId}_bill`), err.message);
      }
    });
  });

  document.querySelectorAll(".copy-first-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncFormInputsToDraft();
      const selected = state.platforms.filter((p) => state.selectedPlatforms.has(p.id));
      if (selected.length < 2) return;
      const src = getOrInitDraftItem(selected[0].id);
      const targetId = btn.dataset.target;
      const dst = getOrInitDraftItem(targetId);
      dst.order_date = src.order_date;
      dst.issue_type = src.issue_type;
      dst.app_response_status = src.app_response_status;
      dst.description = src.description;
      buildMultiPlatformForm();
    });
  });
}

function validateComplaintStep() {
  syncFormInputsToDraft();
  clearValidationErrors($("viewComplaintForm"));
  hideBanner("complaintFormBanner");

  let hasError = false;
  const todayStr = new Date().toISOString().slice(0, 10);

  if (!validateMobileClient(state.draftCommon.mobile_no)) {
    setFieldError("err_common_mobile", $("commonMobileNo"), "Valid 10-digit mobile number is required.");
    hasError = true;
  }
  if (!state.draftCommon.complaint_date) {
    setFieldError("err_common_date", $("commonComplaintDate"), "Complaint date is required.");
    hasError = true;
  } else if (state.draftCommon.complaint_date > todayStr) {
    setFieldError("err_common_date", $("commonComplaintDate"), "Complaint date cannot be in the future.");
    hasError = true;
  }

  const selected = state.platforms.filter((p) => state.selectedPlatforms.has(p.id));
  selected.forEach((plat) => {
    const item = getOrInitDraftItem(plat.id);
    if (item.order_id.length < 4) {
      setFieldError(
        `err_pf_${plat.id}_order_id`,
        document.querySelector(`.pf-order-id[data-plat="${plat.id}"]`),
        "Order ID is required (min 4 characters)."
      );
      hasError = true;
    }
    if (item.product_name.length < 2) {
      setFieldError(
        `err_pf_${plat.id}_product_name`,
        document.querySelector(`.pf-product-name[data-plat="${plat.id}"]`),
        "Product name is required."
      );
      hasError = true;
    }
    if (!item.order_date) {
      setFieldError(
        `err_pf_${plat.id}_order_date`,
        document.querySelector(`.pf-order-date[data-plat="${plat.id}"]`),
        "Order date is required."
      );
      hasError = true;
    } else if (item.order_date > todayStr) {
      setFieldError(
        `err_pf_${plat.id}_order_date`,
        document.querySelector(`.pf-order-date[data-plat="${plat.id}"]`),
        "Order date cannot be in the future."
      );
      hasError = true;
    }
    if (item.bill_invoice_no.length < 3) {
      setFieldError(
        `err_pf_${plat.id}_bill_no`,
        document.querySelector(`.pf-bill-no[data-plat="${plat.id}"]`),
        "Bill / Invoice number is required."
      );
      hasError = true;
    }
    if (!item.issue_type) {
      setFieldError(
        `err_pf_${plat.id}_issue_type`,
        document.querySelector(`.pf-issue-type[data-plat="${plat.id}"]`),
        "Select the product issue type."
      );
      hasError = true;
    }
    if (!item.app_response_status) {
      setFieldError(
        `err_pf_${plat.id}_app_status`,
        document.querySelector(`.pf-app-status[data-plat="${plat.id}"]`),
        "Select how the shopping app responded."
      );
      hasError = true;
    }
    if (item.description.length < 15) {
      setFieldError(
        `err_pf_${plat.id}_description`,
        document.querySelector(`.pf-description[data-plat="${plat.id}"]`),
        "Describe the issue clearly (minimum 15 characters)."
      );
      hasError = true;
    }
    if (!item.photo_data_url || !item.photo_file_name) {
      setFieldError(
        `err_pf_${plat.id}_photo`,
        $(`box_pf_${plat.id}_photo`),
        "Photo evidence is required."
      );
      hasError = true;
    }
    if (!item.bill_data_url || !item.bill_file_name) {
      setFieldError(
        `err_pf_${plat.id}_bill`,
        $(`box_pf_${plat.id}_bill`),
        "Bill invoice upload is required."
      );
      hasError = true;
    }
  });

  if (hasError) {
    showBanner(
      "complaintFormBanner",
      "Validation error: all information, photo evidence, and bill invoice fields must be filled."
    );
    const firstInvalid = $("viewComplaintForm").querySelector(".invalid");
    firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  }
  return true;
}

/* ---------------- RESPONSE TIER & ₹149 PAYMENT ---------------- */
function setResponseTier(tier) {
  state.responseTier = tier;
  $("tierNormalCard").classList.toggle("selected", tier === "normal");
  $("tierQuickCard").classList.toggle("selected", tier === "quick");
  $("quickPaymentPanel").classList.toggle("hidden", tier !== "quick");
  $("finalSubmitComplaintBtn").textContent =
    tier === "quick"
      ? "Pay ₹149/- & Submit Quick Complaint"
      : "Submit Complaint (Normal — 2 Days)";
  hideBanner("tierErrorBanner");
  clearValidationErrors($("quickPaymentPanel"));
}

async function handleFinalComplaintSubmit() {
  clearValidationErrors($("quickPaymentPanel"));
  hideBanner("tierErrorBanner");

  if (state.responseTier === "quick") {
    const method = $("payMethod").value;
    const ref = $("payRef").value.trim();
    let err = false;
    if (!method) {
      setFieldError("err_pay_method", $("payMethod"), "Select a payment method.");
      err = true;
    }
    if (ref.length < 4) {
      setFieldError("err_pay_ref", $("payRef"), "Enter your UPI ID / Card last 4 digits / Bank reference.");
      err = true;
    }
    if (err) {
      showBanner("tierErrorBanner", "Complete the ₹149 payment details to get 7-hour quick response.");
      return;
    }
    state.paymentMethod = method;
    state.paymentRef = ref;
  }

  const selected = state.platforms.filter((p) => state.selectedPlatforms.has(p.id));
  const payload = {
    complaint_date: state.draftCommon.complaint_date,
    mobile_no: state.draftCommon.mobile_no,
    response_tier: state.responseTier,
    payment_method: state.responseTier === "quick" ? state.paymentMethod : "",
    payment_ref: state.responseTier === "quick" ? state.paymentRef : "",
    items: selected.map((p) => getOrInitDraftItem(p.id)),
  };

  try {
    $("finalSubmitComplaintBtn").disabled = true;
    const res = await apiFetch("/api/complaints/batch", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    // Clear draft after successful submission
    state.selectedPlatforms.clear();
    state.draftItems = {};
    setResponseTier("normal");
    $("payMethod").value = "";
    $("payRef").value = "";

    await refreshAccountAndPlatforms();
    renderThankYou(res);
    switchView("viewThankYou");
  } catch (err) {
    showBanner("tierErrorBanner", err.message);
  } finally {
    $("finalSubmitComplaintBtn").disabled = false;
  }
}

function renderThankYou(res) {
  const isQuick = res.response_tier === "quick";
  $("thankYouSummaryBox").innerHTML = `
    <div><small>Batch Reference</small><strong>${escapeHtml(res.batch_id)}</strong></div>
    <div><small>Ticket ID(s)</small><strong>${escapeHtml(res.ticket_codes.join(", "))}</strong></div>
    <div><small>Response Plan</small><strong>${isQuick ? "Quick Priority (₹149 Paid — Within 7 Hours)" : "Normal Free (Within 2 Days / 48 Hours)"}</strong></div>
    <div><small>Expected Response By</small><strong>${escapeHtml(res.sla_deadline)}</strong></div>
    ${
      res.payment_txn_id
        ? `<div><small>Payment Transaction ID</small><strong>${escapeHtml(res.payment_txn_id)}</strong></div>`
        : ""
    }
  `;
}

/* ---------------- CUSTOMER DASHBOARD & EDIT CORRECTIONS ---------------- */
function getStatusBadgeClass(status) {
  if (status.includes("Resolved") || status.includes("Approved")) return "badge-resolved";
  if (status === "Rejected") return "badge-rejected";
  return "badge-status";
}

function findPlatformMeta(platformCode) {
  return (
    state.platforms.find((p) => p.id === platformCode) || {
      name: platformCode.toUpperCase(),
      accent: "#1d4ed8",
      bg: "#eff6ff",
      border: "#bfdbfe",
    }
  );
}

async function loadCustomerDashboard() {
  const res = await apiFetch("/api/complaints");
  state.complaints = res.complaints || [];
  renderCustomerDashboard();
}

function renderCustomerDashboard() {
  const filterPlat = $("dashFilterPlatform").value;
  const list =
    filterPlat === "all"
      ? state.complaints
      : state.complaints.filter((c) => c.platform === filterPlat);

  const visitedCount = state.complaints.filter((c) => c.company_visited).length;
  const quickCount = state.complaints.filter((c) => c.response_tier === "quick").length;
  const resolvedCount = state.complaints.filter((c) =>
    ["Approved - Refund/Replacement", "Resolved"].includes(c.status)
  ).length;

  $("customerStatsGrid").innerHTML = `
    <div class="stat-card"><span>Total Complaints</span><b>${state.complaints.length}</b></div>
    <div class="stat-card"><span>Quick ₹149 (7 Hr)</span><b style="color:var(--warning);">${quickCount}</b></div>
    <div class="stat-card"><span>Company Visited</span><b style="color:var(--success);">${visitedCount}</b></div>
    <div class="stat-card"><span>Approved / Resolved</span><b style="color:var(--primary);">${resolvedCount}</b></div>
  `;

  const container = $("customerComplaintList");
  if (!list.length) {
    container.innerHTML = `
      <div class="card" style="text-align:center;padding:32px;">
        <h3 style="margin:0 0 8px;">No Complaints Found</h3>
        <p style="margin:0 0 14px;color:var(--text-muted);">
          Select shopping platforms on the Home page or click "+ New Complaint" at the bottom-right corner.
        </p>
        <button type="button" class="btn btn-primary" onclick="goHomeToSelectApps()">File Your First Complaint</button>
      </div>
    `;
    return;
  }

  container.innerHTML = "";
  list.forEach((c) => {
    const plat = findPlatformMeta(c.platform);
    const isQuick = c.response_tier === "quick";
    const card = document.createElement("div");
    card.className = "complaint-card";

    const visitIdentificationHtml = c.company_visited
      ? `
        <div class="company-id-box">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="id-seal">&#10003; Company Identification Verified</span>
              <strong>${escapeHtml(c.visited_by_platform || `${plat.name} Grievance Desk`)}</strong>
            </div>
            <div style="font-size:13px;color:var(--text-main);">
              Visited by Manager: <strong>${escapeHtml(c.visited_by_name)}</strong>
              &bull; Official ID: <strong>${escapeHtml(c.visited_by_badge_id)}</strong>
              &bull; Visited At: <span>${escapeHtml(c.visited_at)}</span>
            </div>
            ${
              c.company_reply
                ? `<div style="margin-top:6px;font-size:13px;color:var(--text-secondary);"><strong>Company Reply:</strong> ${escapeHtml(c.company_reply)}</div>`
                : ""
            }
          </div>
        </div>
      `
      : `
        <div class="company-id-pending">
          <strong>Awaiting Company Visit:</strong> ${escapeHtml(plat.name)} manager has not opened this complaint yet.
          Company Identification will appear here once visited.
        </div>
      `;

    card.innerHTML = `
      <div class="complaint-card-top">
        <div>
          <div class="badge-row" style="margin-bottom:6px;">
            <span class="platform-logo-pill" style="color:${plat.accent};background:${plat.bg};border-color:${plat.border};">
              ${escapeHtml(plat.name)}
            </span>
            <strong>${escapeHtml(c.ticket_code)}</strong>
            <span class="badge ${isQuick ? "badge-quick" : "badge-normal"}">
              ${isQuick ? "&#9889; Quick ₹149 (7 Hr SLA)" : "Normal Free (2 Days SLA)"}
            </span>
            <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span>
          </div>
          <h3 style="margin:0;font-size:17px;">${escapeHtml(c.product_name)}</h3>
        </div>
        <button type="button" class="btn btn-secondary btn-sm edit-complaint-btn" data-id="${c.id}">
          &#8592; Go Back / Edit Correction
        </button>
      </div>

      <p style="margin:6px 0 0;font-size:13.5px;color:var(--text-secondary);">${escapeHtml(c.description)}</p>

      <div class="complaint-meta-grid">
        <div><small>Order ID</small><b>${escapeHtml(c.order_id)}</b></div>
        <div><small>Issue Type</small><b>${escapeHtml(c.issue_type)}</b></div>
        <div><small>Shopping App Status</small><b>${escapeHtml(c.app_response_status)}</b></div>
        <div><small>Order / Complaint Date</small><b>${escapeHtml(c.order_date)} / ${escapeHtml(c.complaint_date)}</b></div>
        <div><small>Mobile No.</small><b>${escapeHtml(c.mobile_no)}</b></div>
        <div><small>Bill / Invoice No.</small><b>${escapeHtml(c.bill_invoice_no)}</b></div>
        <div><small>SLA Target Deadline</small><b>${escapeHtml(c.sla_deadline)}</b></div>
        ${c.payment_txn_id ? `<div><small>₹149 Payment Txn</small><b>${escapeHtml(c.payment_txn_id)}</b></div>` : ""}
      </div>

      <div class="evidence-links">
        <a class="evidence-link" href="${escapeHtml(c.photo_evidence_path)}" target="_blank">
          &#128247; View Photo Evidence (${escapeHtml(c.photo_evidence_name)})
        </a>
        <a class="evidence-link" href="${escapeHtml(c.bill_invoice_path)}" target="_blank">
          &#128196; View Bill Invoice (${escapeHtml(c.bill_invoice_name)})
        </a>
      </div>

      ${visitIdentificationHtml}
    `;
    container.appendChild(card);
  });

  document.querySelectorAll(".edit-complaint-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.id);
      const found = state.complaints.find((c) => c.id === id);
      if (found) openEditComplaintView(found);
    });
  });
}

window.goHomeToSelectApps = function () {
  renderPlatformCards();
  switchView("viewHome");
};

function openEditComplaintView(c) {
  state.editingComplaint = c;
  state.editFiles = {
    photo_data_url: null,
    photo_file_name: null,
    bill_data_url: null,
    bill_file_name: null,
  };
  clearValidationErrors($("viewEditComplaint"));
  hideBanner("editFormBanner");

  $("editSubtitle").textContent = `Ticket ${c.ticket_code} (${findPlatformMeta(c.platform).name}) — Make your corrections below and save.`;
  $("editOrderId").value = c.order_id;
  $("editProductName").value = c.product_name;
  $("editOrderDate").value = c.order_date;
  $("editComplaintDate").value = c.complaint_date;
  $("editMobileNo").value = c.mobile_no;
  $("editBillNo").value = c.bill_invoice_no;
  $("editIssueType").value = c.issue_type;
  $("editAppStatus").value = c.app_response_status;
  $("editDescription").value = c.description;
  $("editPhotoInput").value = "";
  $("editBillInput").value = "";
  $("editPhotoPreview").textContent = `Current file: ${c.photo_evidence_name}`;
  $("editBillPreview").textContent = `Current file: ${c.bill_invoice_name}`;

  switchView("viewEditComplaint");
}

async function handleEditComplaintSave(e) {
  e.preventDefault();
  if (!state.editingComplaint) return;

  clearValidationErrors($("editComplaintForm"));
  hideBanner("editFormBanner");

  const payload = {
    order_id: $("editOrderId").value.trim(),
    product_name: $("editProductName").value.trim(),
    order_date: $("editOrderDate").value.trim(),
    complaint_date: $("editComplaintDate").value.trim(),
    mobile_no: $("editMobileNo").value.trim(),
    bill_invoice_no: $("editBillNo").value.trim(),
    issue_type: $("editIssueType").value,
    app_response_status: $("editAppStatus").value,
    description: $("editDescription").value.trim(),
    photo_data_url: state.editFiles.photo_data_url,
    photo_file_name: state.editFiles.photo_file_name,
    bill_data_url: state.editFiles.bill_data_url,
    bill_file_name: state.editFiles.bill_file_name,
  };

  let hasError = false;
  if (payload.order_id.length < 4) {
    setFieldError("err_edit_order_id", $("editOrderId"), "Order ID is required (min 4 characters).");
    hasError = true;
  }
  if (payload.product_name.length < 2) {
    setFieldError("err_edit_product_name", $("editProductName"), "Product name is required.");
    hasError = true;
  }
  if (!payload.order_date) {
    setFieldError("err_edit_order_date", $("editOrderDate"), "Order date is required.");
    hasError = true;
  }
  if (!payload.complaint_date) {
    setFieldError("err_edit_complaint_date", $("editComplaintDate"), "Complaint date is required.");
    hasError = true;
  }
  if (!validateMobileClient(payload.mobile_no)) {
    setFieldError("err_edit_mobile_no", $("editMobileNo"), "Valid 10-digit mobile number is required.");
    hasError = true;
  }
  if (payload.bill_invoice_no.length < 3) {
    setFieldError("err_edit_bill_invoice_no", $("editBillNo"), "Bill / Invoice number is required.");
    hasError = true;
  }
  if (!payload.issue_type) {
    setFieldError("err_edit_issue_type", $("editIssueType"), "Issue type is required.");
    hasError = true;
  }
  if (!payload.app_response_status) {
    setFieldError("err_edit_app_response_status", $("editAppStatus"), "Shopping app response is required.");
    hasError = true;
  }
  if (payload.description.length < 15) {
    setFieldError("err_edit_description", $("editDescription"), "Description must be at least 15 characters.");
    hasError = true;
  }

  if (hasError) {
    showBanner("editFormBanner", "Please fill all required fields before saving corrections.");
    return;
  }

  try {
    await apiFetch(`/api/complaints/${state.editingComplaint.id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    await loadCustomerDashboard();
    switchView("viewDashboard");
  } catch (err) {
    showBanner("editFormBanner", err.message);
  }
}

/* ---------------- COMPANY MANAGER PORTAL (VISITS & IDENTIFICATION) ---------------- */
async function loadManagerPortal() {
  const res = await apiFetch("/api/complaints");
  state.complaints = res.complaints || [];
  renderManagerPortal();
}

function renderManagerPortal() {
  const plat = findPlatformMeta(state.user.platform_code || "");
  $("managerPortalTitle").textContent = `${plat.name} Company Manager Portal`;
  $("managerPortalSub").textContent =
    `Logged in as ${state.user.full_name} (Official ID: ${state.user.manager_badge_id}). Inspecting a complaint stamps your Company Identification on the customer's dashboard.`;

  const list = state.complaints;
  const quickCount = list.filter((c) => c.response_tier === "quick").length;
  const visitedCount = list.filter((c) => c.company_visited).length;
  const pendingCount = list.filter((c) => !c.company_visited).length;

  $("managerStatsGrid").innerHTML = `
    <div class="stat-card"><span>${escapeHtml(plat.name)} Complaints</span><b>${list.length}</b></div>
    <div class="stat-card"><span>Priority ₹149 (7 Hr)</span><b style="color:var(--warning);">${quickCount}</b></div>
    <div class="stat-card"><span>Visited by Us</span><b style="color:var(--success);">${visitedCount}</b></div>
    <div class="stat-card"><span>Not Visited Yet</span><b style="color:var(--danger);">${pendingCount}</b></div>
  `;

  const container = $("managerComplaintList");
  if (!list.length) {
    container.innerHTML = `<div class="card"><p style="margin:0;">No complaints assigned to ${escapeHtml(plat.name)} yet.</p></div>`;
    return;
  }

  container.innerHTML = "";
  list.forEach((c) => {
    const isQuick = c.response_tier === "quick";
    const card = document.createElement("div");
    card.className = "complaint-card";
    card.innerHTML = `
      <div class="complaint-card-top">
        <div>
          <div class="badge-row" style="margin-bottom:6px;">
            <strong>${escapeHtml(c.ticket_code)}</strong>
            <span class="badge ${isQuick ? "badge-quick" : "badge-normal"}">
              ${isQuick ? "&#9889; URGENT: ₹149 Quick (7 Hrs)" : "Normal (2 Days)"}
            </span>
            <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span>
            ${
              c.company_visited
                ? `<span class="id-seal">&#10003; ID Stamped: ${escapeHtml(c.visited_by_badge_id)}</span>`
                : ""
            }
          </div>
          <h3 style="margin:0;font-size:17px;">${escapeHtml(c.product_name)} — ${escapeHtml(c.issue_type)}</h3>
          <span style="font-size:12.5px;color:var(--text-muted);">
            Customer: ${escapeHtml(c.customer_name || "Customer")} (${escapeHtml(c.mobile_no)}) &bull; App Status: ${escapeHtml(c.app_response_status)}
          </span>
        </div>
        <button type="button" class="btn btn-primary btn-sm mgr-visit-btn" data-id="${c.id}">
          ${c.company_visited ? "&#10003; Company Visited" : "Visit &amp; Stamp Company ID"}
        </button>
      </div>

      <p style="margin:6px 0;font-size:13.5px;color:var(--text-secondary);">${escapeHtml(c.description)}</p>

      <div class="complaint-meta-grid">
        <div><small>Order ID</small><b>${escapeHtml(c.order_id)}</b></div>
        <div><small>Bill Invoice No.</small><b>${escapeHtml(c.bill_invoice_no)}</b></div>
        <div><small>Order / Complaint Date</small><b>${escapeHtml(c.order_date)} / ${escapeHtml(c.complaint_date)}</b></div>
        <div><small>SLA Deadline</small><b>${escapeHtml(c.sla_deadline)}</b></div>
      </div>

      <div class="evidence-links">
        <a class="evidence-link" href="${escapeHtml(c.photo_evidence_path)}" target="_blank">&#128247; Inspect Photo Evidence</a>
        <a class="evidence-link" href="${escapeHtml(c.bill_invoice_path)}" target="_blank">&#128196; Inspect Bill Invoice</a>
      </div>

      <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border-color);">
        <div class="form-grid">
          <div class="form-group">
            <label>Official Decision Status <span class="req-star">*</span></label>
            <select class="form-control mgr-status-select" data-id="${c.id}">
              <option value="Under Review" ${c.status === "Under Review" ? "selected" : ""}>Under Review</option>
              <option value="Approved - Refund/Replacement" ${c.status === "Approved - Refund/Replacement" ? "selected" : ""}>Approved - Refund/Replacement</option>
              <option value="Resolved" ${c.status === "Resolved" ? "selected" : ""}>Resolved</option>
              <option value="Rejected" ${c.status === "Rejected" ? "selected" : ""}>Rejected</option>
            </select>
          </div>
          <div class="form-group">
            <label>Official Company Reply <span class="req-star">*</span></label>
            <input type="text" class="form-control mgr-reply-input" data-id="${c.id}" value="${escapeHtml(c.company_reply || "")}" placeholder="Enter manager resolution note for customer..." />
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
          <span class="error-text" id="err_mgr_${c.id}"></span>
          <button type="button" class="btn btn-success btn-sm mgr-respond-btn" data-id="${c.id}">
            Send Official Company Response
          </button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  document.querySelectorAll(".mgr-visit-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.id);
      await apiFetch(`/api/manager/complaints/${id}/visit`, { method: "POST" });
      await loadManagerPortal();
      await refreshAccountAndPlatforms();
    });
  });

  document.querySelectorAll(".mgr-respond-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.id);
      const status = document.querySelector(`.mgr-status-select[data-id="${id}"]`).value;
      const reply = document.querySelector(`.mgr-reply-input[data-id="${id}"]`).value.trim();
      const errEl = $(`err_mgr_${id}`);
      errEl.textContent = "";

      if (reply.length < 5) {
        errEl.textContent = "Official reply must be at least 5 characters.";
        return;
      }

      try {
        await apiFetch(`/api/manager/complaints/${id}/respond`, {
          method: "POST",
          body: JSON.stringify({ status, company_reply: reply }),
        });
        await loadManagerPortal();
        await refreshAccountAndPlatforms();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  });
}

/* ---------------- HELP & SUPPORT (TOP-LEFT CORNER) ---------------- */
async function loadSupportMessages() {
  try {
    const res = await apiFetch("/api/support");
    const faqContainer = $("faqContainer");
    faqContainer.innerHTML = "";
    (res.faqs || []).forEach((f) => {
      const item = document.createElement("div");
      item.className = "faq-item";
      item.innerHTML = `
        <button type="button">${escapeHtml(f.question)}</button>
        <p>${escapeHtml(f.answer)}</p>
      `;
      item.querySelector("button").addEventListener("click", () => {
        $("supportMsgInput").value = f.question;
      });
      faqContainer.appendChild(item);
    });

    if (res.messages && res.messages.length) {
      const box = $("supportChatBox");
      box.innerHTML = "";
      res.messages.forEach((m) => appendSupportBubble(m.sender, m.message));
    }
  } catch {
    // Keep default support welcome message on network error
  }
}

function appendSupportBubble(sender, text) {
  const box = $("supportChatBox");
  const div = document.createElement("div");
  div.className = `chat-msg ${sender === "user" ? "user" : "support"}`;
  div.textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function openSupportDrawer() {
  $("modalBackdrop").classList.remove("hidden");
  $("supportDrawer").classList.remove("hidden");
}

function closeOverlays() {
  $("modalBackdrop").classList.add("hidden");
  $("supportDrawer").classList.add("hidden");
  $("editProfileModal").classList.add("hidden");
  $("paymentsModal").classList.add("hidden");
  $("passwordModal").classList.add("hidden");
  $("profileDropdown").classList.add("hidden");
}

function openModal(modalId) {
  closeOverlays();
  $("modalBackdrop").classList.remove("hidden");
  $(modalId).classList.remove("hidden");
}

/* ---------------- PROFILE & ACCOUNT ACCESSORY (TOP-RIGHT) ---------------- */
function openEditProfileModal() {
  if (!state.user) return;
  clearValidationErrors($("editProfileForm"));
  hideBanner("editProfileBanner");
  $("profName").value = state.user.full_name;
  $("profEmail").value = state.user.email;
  $("profMobile").value = state.user.mobile;
  $("profNotifyEmail").checked = Boolean(state.user.notify_email);
  $("profNotifySms").checked = Boolean(state.user.notify_sms);
  openModal("editProfileModal");
}

async function handleEditProfileSubmit(e) {
  e.preventDefault();
  clearValidationErrors($("editProfileForm"));
  hideBanner("editProfileBanner");

  const payload = {
    full_name: $("profName").value.trim(),
    email: $("profEmail").value.trim(),
    mobile: $("profMobile").value.trim(),
    notify_email: $("profNotifyEmail").checked,
    notify_sms: $("profNotifySms").checked,
  };

  let err = false;
  if (payload.full_name.length < 3) {
    setFieldError("err_prof_full_name", $("profName"), "Full name must be at least 3 characters.");
    err = true;
  }
  if (!validateEmailClient(payload.email)) {
    setFieldError("err_prof_email", $("profEmail"), "Enter a valid email address.");
    err = true;
  }
  if (!validateMobileClient(payload.mobile)) {
    setFieldError("err_prof_mobile", $("profMobile"), "Enter a valid 10-digit mobile number.");
    err = true;
  }
  if (err) return;

  try {
    const res = await apiFetch("/api/me", { method: "PUT", body: JSON.stringify(payload) });
    state.user = res.user;
    updateTopBarForUser();
    showBanner("editProfileBanner", "Profile updated successfully!", "success");
  } catch (ex) {
    showBanner("editProfileBanner", ex.message, "error");
  }
}

function openPaymentsModal() {
  const container = $("paymentsListContainer");
  if (!state.payments.length) {
    container.innerHTML = `<p style="color:var(--text-muted);font-size:14px;">No ₹149 Quick Response payments made yet.</p>`;
  } else {
    container.innerHTML = state.payments
      .map(
        (p) => `
        <div class="complaint-card" style="padding:14px;margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${escapeHtml(p.txn_id)}</strong>
            <span class="badge badge-quick">Paid ₹${p.amount}/-</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:6px;">
            Tickets: <b>${escapeHtml(p.ticket_codes)}</b><br/>
            Mode: ${escapeHtml(p.payment_method)} (${escapeHtml(p.payment_ref)}) &bull; Date: ${escapeHtml(p.created_at)}
          </div>
        </div>
      `
      )
      .join("");
  }
  openModal("paymentsModal");
}

async function handlePasswordSubmit(e) {
  e.preventDefault();
  clearValidationErrors($("changePasswordForm"));
  hideBanner("passwordBanner");

  const payload = {
    current_password: $("currPass").value,
    new_password: $("newPass").value,
    confirm_new_password: $("confNewPass").value,
  };

  let err = false;
  if (!payload.current_password) {
    setFieldError("err_pw_current_password", $("currPass"), "Current password is required.");
    err = true;
  }
  if (payload.new_password.length < 6) {
    setFieldError("err_pw_new_password", $("newPass"), "New password must be at least 6 characters.");
    err = true;
  }
  if (payload.new_password !== payload.confirm_new_password) {
    setFieldError("err_pw_confirm_new_password", $("confNewPass"), "Passwords do not match.");
    err = true;
  }
  if (err) return;

  try {
    const res = await apiFetch("/api/me/password", { method: "PUT", body: JSON.stringify(payload) });
    $("changePasswordForm").reset();
    showBanner("passwordBanner", res.message, "success");
  } catch (ex) {
    if (ex.errors?.current_password) {
      setFieldError("err_pw_current_password", $("currPass"), ex.errors.current_password);
    }
    showBanner("passwordBanner", ex.message, "error");
  }
}

/* ---------------- WIRE EVENTS & BOOT ---------------- */
function bindAllEvents() {
  $("tabLoginBtn").addEventListener("click", () => setAuthMode("login"));
  $("tabRegisterBtn").addEventListener("click", () => setAuthMode("register"));
  $("regRole").addEventListener("change", (e) => {
    $("regPlatformGroup").classList.toggle("hidden", e.target.value !== "manager");
  });

  $("loginForm").addEventListener("submit", handleLoginSubmit);
  $("registerForm").addEventListener("submit", handleRegisterSubmit);

  document.querySelectorAll(".demo-chip[data-demo-email]").forEach((chip) => {
    chip.addEventListener("click", () => {
      setAuthMode("login");
      $("loginEmail").value = chip.dataset.demoEmail;
      $("loginPassword").value = chip.dataset.demoPass;
    });
  });

  $("topAuthSwitchBtn").addEventListener("click", () => {
    setAuthMode($("loginForm").classList.contains("hidden") ? "login" : "register");
  });

  $("brandHomeBtn").addEventListener("click", async (e) => {
    if (e.target.closest(".nav-tab")) return;
    if (!state.user) return switchView("viewAuth");
    if (state.user.role === "manager") {
      await loadManagerPortal();
      switchView("viewManager");
    } else {
      await refreshAccountAndPlatforms();
      renderPlatformCards();
      switchView("viewHome");
    }
  });

  $("navHomeBtn").addEventListener("click", async () => {
    await refreshAccountAndPlatforms();
    renderPlatformCards();
    switchView("viewHome");
  });

  $("navDashboardBtn").addEventListener("click", async () => {
    await loadCustomerDashboard();
    switchView("viewDashboard");
  });

  $("navManagerBtn").addEventListener("click", async () => {
    await loadManagerPortal();
    switchView("viewManager");
  });

  $("homeGoDashboardBtn").addEventListener("click", async () => {
    await loadCustomerDashboard();
    switchView("viewDashboard");
  });

  $("selectAllPlatformsBtn").addEventListener("click", () => {
    state.platforms.forEach((p) => state.selectedPlatforms.add(p.id));
    hideBanner("platformSelectionError");
    renderPlatformCards();
  });

  $("clearPlatformsBtn").addEventListener("click", () => {
    state.selectedPlatforms.clear();
    renderPlatformCards();
  });

  $("startMultiComplaintBtn").addEventListener("click", () => {
    if (state.selectedPlatforms.size === 0) {
      showBanner(
        "platformSelectionError",
        "Validation error: Please select at least one shopping platform (or Select All Apps) to continue."
      );
      return;
    }
    buildMultiPlatformForm();
    switchView("viewComplaintForm");
  });

  const goBackToPlatforms = () => {
    syncFormInputsToDraft();
    renderPlatformCards();
    switchView("viewHome");
  };
  $("formGoBackPlatformsBtn").addEventListener("click", goBackToPlatforms);
  $("formGoBackBottomBtn").addEventListener("click", goBackToPlatforms);

  $("proceedToTierBtn").addEventListener("click", () => {
    if (validateComplaintStep()) {
      setResponseTier(state.responseTier || "normal");
      switchView("viewResponseTier");
    }
  });

  const goBackToDetails = () => {
    buildMultiPlatformForm();
    switchView("viewComplaintForm");
  };
  $("tierGoBackBtn").addEventListener("click", goBackToDetails);
  $("tierGoBackBottomBtn").addEventListener("click", goBackToDetails);

  $("tierNormalCard").addEventListener("click", () => setResponseTier("normal"));
  $("tierQuickCard").addEventListener("click", () => setResponseTier("quick"));
  $("fillDemoUpiBtn").addEventListener("click", () => {
    $("payMethod").value = "UPI";
    $("payRef").value = "mani@okaxis";
    clearValidationErrors($("quickPaymentPanel"));
  });

  $("finalSubmitComplaintBtn").addEventListener("click", handleFinalComplaintSubmit);

  $("thankYouDashboardBtn").addEventListener("click", async () => {
    await loadCustomerDashboard();
    switchView("viewDashboard");
  });
  $("thankYouHomeBtn").addEventListener("click", () => {
    renderPlatformCards();
    switchView("viewHome");
  });

  $("fabNewComplaintBtn").addEventListener("click", async () => {
    await refreshAccountAndPlatforms();
    renderPlatformCards();
    switchView("viewHome");
  });

  $("dashFilterPlatform").addEventListener("change", renderCustomerDashboard);
  $("refreshDashboardBtn").addEventListener("click", loadCustomerDashboard);
  $("refreshManagerBtn").addEventListener("click", loadManagerPortal);

  const backToDash = () => switchView("viewDashboard");
  $("editCancelBackBtn").addEventListener("click", backToDash);
  $("editCancelBottomBtn").addEventListener("click", backToDash);
  $("editComplaintForm").addEventListener("submit", handleEditComplaintSave);

  $("editPhotoInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    state.editFiles.photo_data_url = dataUrl;
    state.editFiles.photo_file_name = file.name;
    $("editPhotoPreview").textContent = `✓ New photo selected: ${file.name}`;
  });

  $("editBillInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    state.editFiles.bill_data_url = dataUrl;
    state.editFiles.bill_file_name = file.name;
    $("editBillPreview").textContent = `✓ New invoice selected: ${file.name}`;
  });

  // Top-left Help & Support
  $("openSupportBtn").addEventListener("click", openSupportDrawer);
  $("closeSupportBtn").addEventListener("click", closeOverlays);
  $("modalBackdrop").addEventListener("click", closeOverlays);

  $("supportMsgForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("err_support_msg").textContent = "";
    const msg = $("supportMsgInput").value.trim();
    if (msg.length < 2) {
      $("err_support_msg").textContent = "Please type a support message.";
      return;
    }
    try {
      const res = await apiFetch("/api/support/message", {
        method: "POST",
        body: JSON.stringify({ message: msg }),
      });
      appendSupportBubble("user", res.user_message.message);
      appendSupportBubble("support", res.support_reply.message);
      $("supportMsgInput").value = "";
    } catch (err) {
      $("err_support_msg").textContent = err.message;
    }
  });

  // Top-right Profile & Account accessory
  $("profileTriggerBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    $("profileDropdown").classList.toggle("hidden");
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#profileWrapper")) {
      $("profileDropdown").classList.add("hidden");
    }
  });

  $("ddEditProfileBtn").addEventListener("click", openEditProfileModal);
  $("ddPaymentsBtn").addEventListener("click", openPaymentsModal);
  $("ddPasswordBtn").addEventListener("click", () => {
    clearValidationErrors($("changePasswordForm"));
    hideBanner("passwordBanner");
    $("changePasswordForm").reset();
    openModal("passwordModal");
  });
  $("ddDashboardBtn").addEventListener("click", async () => {
    closeOverlays();
    if (state.user?.role === "manager") {
      await loadManagerPortal();
      switchView("viewManager");
    } else {
      await loadCustomerDashboard();
      switchView("viewDashboard");
    }
  });
  $("ddLogoutBtn").addEventListener("click", async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    logoutLocal();
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", closeOverlays);
  });
  $("editProfileForm").addEventListener("submit", handleEditProfileSubmit);
  $("changePasswordForm").addEventListener("submit", handlePasswordSubmit);
}

async function initApp() {
  bindAllEvents();
  await loadSupportMessages();

  if (state.token) {
    try {
      await enterAuthenticatedWorkspace();
      return;
    } catch {
      logoutLocal();
    }
  } else {
    updateTopBarForUser();
    switchView("viewAuth");
  }
}

initApp();
