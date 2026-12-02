/*
  STUDENT MARKETPLACE - Firebase version
  --------------------------------------------------------------
  QUICK CODE GUIDE:
  - Firebase setup ................ top of this file (config is in src/firebase-config.js)
  - Login / sign up / log out ..... setUpLogin(), updateNav()
  - Listings (buy page) ........... loadListings(), renderListings(), showItemDetails()
  - Buying an item ................ checkout -> buyItem() writes to "purchases", marks listing "sold"
  - Selling an item ............... setUpSellForm()      -> writes to "listings"
  - Purchase history .............. renderHistory()      -> reads "purchases"
  - Seller history ................ renderSellerHistory() -> reads the seller's listings
  - Inquiries ..................... setUpInquiryForm(), renderInquiries() -> sent and received messages

  FIRESTORE COLLECTIONS
  - users/{uid}      : name, email
  - listings/{id}    : title, price, category, quality, place, description, image,
                       sellerUid, sellerName, status ("available" | "sold"),
                       buyerUid, buyerName, soldMs, createdMs
  - purchases/{id}   : buyerUid, buyerName, listingId, title, price, sellerUid, sellerName, place, paymentMethod, createdMs
  - inquiries/{id}   : fromUid, fromName, sellerUid, sellerName, listingId, listingTitle, message, createdMs

  This file is an ES module, so every page loads it with <script type="module">.
  Open the site through a local server (e.g. VS Code "Live Server"), not by double-clicking the HTML files.
*/

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, updateProfile, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, getDocs, setDoc, deleteDoc, updateDoc,
  query, where, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

// ---------------------------------------------------------------
// Basic helpers
// ---------------------------------------------------------------
function byId(id) { return document.getElementById(id); }

// Build an element safely (textContent means user-typed text can never inject HTML).
function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatPrice(price) { return "₹" + Number(price).toLocaleString("en-IN"); }
function formatDate(ms) { return ms ? new Date(ms).toLocaleDateString("en-IN") : ""; }

// Show a pop-up message at the top of the screen.
// kind: "success" (green), "error" (red) or "info" (gold, default). sticky = stays until closed.
function showStatus(message, kind, sticky) {
  kind = kind || "info";
  var box = byId("toast-container");
  if (!box) {
    box = el("div", "toast-container");
    box.id = "toast-container";
    document.body.appendChild(box);
  }
  // Do not stack identical messages.
  for (var i = 0; i < box.children.length; i++) {
    if (box.children[i].dataset.message === message) return;
  }

  var toast = el("div", "toast " + kind);
  toast.dataset.message = message;
  toast.setAttribute("role", kind === "error" ? "alert" : "status");
  toast.appendChild(el("span", "toast-icon", kind === "success" ? "✓" : kind === "error" ? "!" : "i"));
  toast.appendChild(el("span", "toast-text", message));

  var close = el("button", "toast-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss message");
  function dismiss() {
    toast.classList.add("leaving");
    setTimeout(function () { toast.remove(); }, 220);
  }
  close.addEventListener("click", dismiss);
  toast.appendChild(close);

  box.appendChild(toast);
  while (box.children.length > 3) box.removeChild(box.firstChild); // Keep at most 3 on screen.
  if (!sticky) setTimeout(dismiss, kind === "error" ? 8000 : 5000);
}

// Turn Firebase error codes into messages a student can understand.
function friendlyError(error) {
  var code = error && error.code ? error.code : "";
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") return "Incorrect email or password.";
  if (code === "auth/email-already-in-use") return "An account with this email already exists. Try logging in instead.";
  if (code === "auth/weak-password") return "Password must be at least 6 characters.";
  if (code === "auth/invalid-email") return "That email address does not look right.";
  if (code === "auth/too-many-requests") return "Too many attempts. Wait a minute and try again.";
  if (code === "auth/network-request-failed") return "Network problem. Check your internet connection.";
  if (code === "permission-denied") return "Firestore blocked this action. Check that firestore.rules is published in the Firebase console.";
  return (error && error.message) ? error.message : "Something went wrong. Please try again.";
}

// ---------------------------------------------------------------
// Firebase setup
// ---------------------------------------------------------------
var page = document.body.dataset.page;
var configured = firebaseConfig.apiKey && firebaseConfig.apiKey.indexOf("YOUR_") !== 0;
var auth = null;
var db = null;

if (configured) {
  var firebaseApp = initializeApp(firebaseConfig);
  auth = getAuth(firebaseApp);
  db = getFirestore(firebaseApp);
}

// ---------------------------------------------------------------
// App state
// ---------------------------------------------------------------
var currentUser = null;        // The signed-in Firebase user (or null).
var listings = [];             // All listings loaded from Firestore.
var requests = [];             // Open item requests loaded from Firestore.
var selectedCategory = "All items";
var activeListing = null;      // Listing currently open in the details popup.
var activeRequest = null;      // Request being answered in the contact popup.
var wired = false;             // Make sure event listeners are only added once.
var authBusy = false;          // True while sign-up is still saving the profile.

var DEFAULT_IMAGE = "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=700&q=80";

function displayName() {
  if (!currentUser) return "";
  return currentUser.displayName || currentUser.email.split("@")[0];
}

// ---------------------------------------------------------------
// Navigation / login link
// ---------------------------------------------------------------
function updateNav() {
  // Menu links marked data-auth-only (Buy, Sell, Purchase history, Seller history, Inquiries) show only when logged in.
  var authLinks = document.querySelectorAll("[data-auth-only]");
  for (var i = 0; i < authLinks.length; i++) authLinks[i].hidden = !currentUser;

  var link = byId("login-link");
  if (!link) return;
  if (currentUser) {
    link.textContent = displayName() + " (log out)";
    link.href = "#";
  } else {
    link.textContent = "Login";
    link.href = "login.html";
  }
}

function setUpLogoutLink() {
  var link = byId("login-link");
  if (!link) return;
  link.addEventListener("click", async function (event) {
    if (!currentUser) return; // Not signed in: let the link open login.html.
    event.preventDefault();
    await signOut(auth);
    location.href = "index.html";
  });
}

// Pages that need a login hide their content and show a notice until the student signs in.
function applyLoginGate() {
  var gated = document.querySelectorAll("[data-needs-login]");
  var notice = byId("login-required");
  for (var i = 0; i < gated.length; i++) gated[i].hidden = !currentUser;
  if (notice) {
    notice.hidden = !!currentUser;
    var link = byId("login-required-link");
    if (link) link.href = "login.html?next=" + encodeURIComponent(location.pathname.split("/").pop() || "index.html");
  }
}

// ---------------------------------------------------------------
// Login / sign up
// ---------------------------------------------------------------
function nextPage() {
  var next = new URLSearchParams(location.search).get("next");
  return next && /^[a-z-]+\.html$/.test(next) ? next : "index.html";
}

function setUpLogin() {
  var form = byId("login-form");
  if (!form) return;
  var mode = "login"; // "login" or "signup"

  function updateMode() {
    var signup = mode === "signup";
    byId("name-field").hidden = !signup;
    form.elements.name.required = signup;
    byId("login-title").textContent = signup ? "Create your account" : "Student login";
    byId("login-submit").textContent = signup ? "Create account" : "Log in";
    byId("mode-toggle").textContent = signup ? "I already have an account" : "New here? Create an account";
    form.elements.password.autocomplete = signup ? "new-password" : "current-password";
  }
  updateMode();

  byId("mode-toggle").addEventListener("click", function () {
    mode = mode === "login" ? "signup" : "login";
    updateMode();
  });

  byId("forgot-password").addEventListener("click", async function () {
    var emailField = form.elements.email;
    var email = emailField.value.trim();
    if (!email || !emailField.checkValidity()) {
      showStatus("Type your email address in the box above first, then click 'Forgot password?'.", "error");
      emailField.focus();
      return;
    }
    var button = this;
    button.disabled = true;
    showStatus("Sending reset email...");
    try {
      await sendPasswordResetEmail(auth, email);
      // Firebase does not reveal whether an account exists, so the wording stays neutral.
      showStatus("If an account exists for " + email + ", a password reset link is on its way. Check your inbox and your spam folder.", "success");
    } catch (error) { showStatus(friendlyError(error), "error"); }
    setTimeout(function () { button.disabled = false; }, 5000); // Short pause to avoid accidental repeat clicks.
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;
    var email = form.elements.email.value.trim().toLowerCase();
    var password = form.elements.password.value;
    authBusy = true;
    byId("login-submit").disabled = true;
    try {
      if (mode === "signup") {
        var name = form.elements.name.value.trim();
        var cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: name });
        await setDoc(doc(db, "users", cred.user.uid), { name: name, email: email, createdMs: Date.now() });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      location.href = nextPage();
    } catch (error) {
      authBusy = false;
      byId("login-submit").disabled = false;
      showStatus(friendlyError(error), "error");
    }
  });
}

// ---------------------------------------------------------------
// Listings (Firestore -> buy page)
// ---------------------------------------------------------------
async function loadListings() {
  var snap = await getDocs(collection(db, "listings"));
  listings = [];
  snap.forEach(function (d) {
    var item = d.data();
    item.id = d.id;
    listings.push(item);
  });
}

// Load open requests so students can see what others are looking for.
async function loadRequests() {
  var snap = await getDocs(query(collection(db, "requests"), where("status", "==", "open")));
  requests = [];
  snap.forEach(function (d) {
    var request = d.data();
    request.id = d.id;
    requests.push(request);
  });
}

function findListing(id) {
  for (var i = 0; i < listings.length; i++) if (listings[i].id === id) return listings[i];
  return null;
}

// A listing's photos: the new "images" list, or the single older "image" field.
function getImages(listing) {
  if (Array.isArray(listing.images) && listing.images.length) return listing.images;
  return [listing.image || DEFAULT_IMAGE];
}

function isOwn(listing) { return currentUser && listing.sellerUid === currentUser.uid; }

function buildCard(listing) {
  var card = el("article", "listing");
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", "View listing details: " + listing.title);
  card.addEventListener("click", function () { showItemDetails(listing); });
  card.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      showItemDetails(listing);
    }
  });

  var image = document.createElement("img");
  image.src = listing.image || DEFAULT_IMAGE;
  image.alt = "";

  var info = el("div", "listing-info");

  var title = el("h3", "title details", listing.title);

  var price = el("p", "price", formatPrice(listing.price));
  if (getImages(listing).length > 1) price.appendChild(el("span", "badge", "📷 " + getImages(listing).length));
  var seller = el("p", "seller", listing.sellerName + " · RVU " + listing.place);
  if (isOwn(listing)) seller.appendChild(el("span", "badge", "Your listing"));

  info.appendChild(title);
  info.appendChild(price);
  info.appendChild(seller);
  card.appendChild(image);
  card.appendChild(info);
  return card;
}

// Filter, sort and draw the cards. Called after every search / filter / sort change.
function renderListings() {
  var grid = byId("listing-grid");
  if (!grid) return;
  var search = byId("search-input").value.trim().toLowerCase();
  var order = byId("sort").value;

  var shown = listings.filter(function (l) {
    if (l.status !== "available") return false;
    if (selectedCategory !== "All items" && l.category !== selectedCategory) return false;
    return l.title.toLowerCase().indexOf(search) !== -1;
  });

  shown.sort(function (a, b) {
    if (order === "low") return a.price - b.price;
    if (order === "high") return b.price - a.price;
    return b.createdMs - a.createdMs; // newest first
  });

  grid.innerHTML = "";
  shown.forEach(function (l) { grid.appendChild(buildCard(l)); });
  byId("empty-message").hidden = shown.length > 0;
}

function renderRequests() {
  var list = byId("request-list");
  if (!list) return;
  list.innerHTML = "";
  requests.sort(function (a, b) { return b.createdMs - a.createdMs; });

  requests.forEach(function (request) {
    var row = el("article", "item-row");
    row.appendChild(el("strong", "", request.title));
    var budget = request.budget === null ? "" : " · Budget up to " + formatPrice(request.budget);
    row.appendChild(el("p", "", request.category + budget));
    row.appendChild(el("p", "", request.description));
    row.appendChild(el("p", "seller", "Requested by " + request.requesterName + " · " + formatDate(request.createdMs)));

    var actions = el("div", "row-actions");
    if (currentUser && request.requesterUid === currentUser.uid) {
      var remove = el("button", "button small danger", "Remove request");
      remove.type = "button";
      remove.addEventListener("click", async function () {
        if (!confirm("Remove your request for \"" + request.title + "\"?")) return;
        try {
          await deleteDoc(doc(db, "requests", request.id));
          await loadRequests();
          renderRequests();
          showStatus("Your item request was removed.", "success");
        } catch (error) { showStatus(friendlyError(error), "error"); }
      });
      actions.appendChild(remove);
    } else {
      var respond = el("button", "button small", "I can help");
      respond.type = "button";
      respond.addEventListener("click", function () { respondToRequest(request); });
      actions.appendChild(respond);
    }
    row.appendChild(actions);
    list.appendChild(row);
  });
  byId("request-empty").hidden = requests.length > 0;
}

function respondToRequest(request) {
  if (!currentUser) {
    location.href = "login.html?next=buy.html";
    return;
  }
  if (request.requesterUid === currentUser.uid) return;

  activeRequest = request;
  byId("request-response-title").textContent = request.title + " · Requested by " + request.requesterName;
  byId("request-response-form").reset();
  byId("request-response-modal").hidden = false;
}

function showItemDetails(listing) {
  activeListing = listing;
  var photos = getImages(listing);
  byId("detail-image").src = photos[0];
  byId("detail-image").alt = listing.title;
  var thumbs = byId("detail-thumbs");
  thumbs.innerHTML = "";
  if (photos.length > 1) {
    photos.forEach(function (src, index) {
      var thumb = document.createElement("img");
      thumb.className = "thumb" + (index === 0 ? " active" : "");
      thumb.src = src;
      thumb.alt = "Photo " + (index + 1) + " of " + listing.title;
      thumb.addEventListener("click", function () {
        byId("detail-image").src = src;
        var all = thumbs.querySelectorAll(".thumb");
        for (var k = 0; k < all.length; k++) all[k].classList.remove("active");
        thumb.classList.add("active");
      });
      thumbs.appendChild(thumb);
    });
  }
  byId("detail-title").textContent = listing.title;
  byId("detail-price").textContent = formatPrice(listing.price);
  byId("detail-description").textContent = listing.description;
  byId("detail-quality").textContent = "Quality: " + (listing.quality || "Good");
  byId("detail-seller").textContent = listing.sellerName + " · " + listing.place;

  var buyButton = byId("checkout-button");
  var own = isOwn(listing);
  buyButton.disabled = own;
  buyButton.textContent = own ? "This is your listing" : "Continue to checkout";
  var inquiryButton = byId("ask-about-item");
  inquiryButton.href = "inquiries.html?item=" + encodeURIComponent(listing.id);
  inquiryButton.hidden = !!own;
  byId("details-modal").hidden = false;
}

// ---------------------------------------------------------------
// Buying: one transaction does two things together:
//   1) marks the listing as sold, 2) adds a record to "purchases".
// If someone else bought it first, the transaction fails and nothing is saved.
// ---------------------------------------------------------------
async function buyItem(listing, paymentMethod) {
  if (!currentUser) { location.href = "login.html?next=buy.html"; return; }
  var listingRef = doc(db, "listings", listing.id);
  var purchaseRef = doc(collection(db, "purchases"));
  var now = Date.now();

  await runTransaction(db, async function (tx) {
    var snap = await tx.get(listingRef);
    if (!snap.exists() || snap.data().status !== "available") throw new Error("This item is no longer available.");
    var item = snap.data();
    if (item.sellerUid === currentUser.uid) throw new Error("You cannot buy your own listing.");

    tx.update(listingRef, { status: "sold", buyerUid: currentUser.uid, buyerName: displayName(), soldMs: now });
    tx.set(purchaseRef, {
      buyerUid: currentUser.uid, buyerName: displayName(),
      listingId: listing.id, title: item.title, price: item.price,
      sellerUid: item.sellerUid, sellerName: item.sellerName, place: item.place,
      paymentMethod: paymentMethod,
      createdMs: now
    });
  });
}

function setUpPurchaseButton() {
  var button = byId("checkout-button");
  if (!button) return;
  button.addEventListener("click", function () {
    if (!activeListing || isOwn(activeListing)) return;
    if (!currentUser) { location.href = "login.html?next=buy.html"; return; }
    byId("checkout-item-title").textContent = activeListing.title;
    byId("checkout-seller").textContent = "From " + activeListing.sellerName + " · meetup at " + activeListing.place;
    byId("checkout-total").textContent = formatPrice(activeListing.price);
    byId("checkout-form").reset();
    byId("details-modal").hidden = true;
    byId("checkout-modal").hidden = false;
    byId("checkout-heading").focus();
  });
}

function setUpCheckoutForm() {
  var form = byId("checkout-form");
  if (!form) return;

  byId("back-to-details").addEventListener("click", function () {
    byId("checkout-modal").hidden = true;
    byId("details-modal").hidden = false;
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!activeListing) return;
    if (!currentUser) { location.href = "login.html?next=buy.html"; return; }
    if (isOwn(activeListing)) {
      showStatus("You cannot check out your own listing.", "error");
      return;
    }

    var method = form.querySelector('input[name="paymentMethod"]:checked');
    if (!method) {
      showStatus("Choose a payment method to continue.", "error");
      return;
    }
    var button = byId("confirm-checkout");
    button.disabled = true;
    try {
      await buyItem(activeListing, method.value);
      byId("checkout-modal").hidden = true;
      byId("details-modal").hidden = true;
      activeListing = null;
      await loadListings();
      renderListings();
      showStatus("Order confirmed. No payment was processed.", "success");
    } catch (error) {
      byId("checkout-modal").hidden = true;
      showStatus(friendlyError(error), "error");
      await loadListings();
      renderListings();
    } finally {
      button.disabled = false;
    }
  });
}

// ---------------------------------------------------------------
// Purchase history (what I bought)
// ---------------------------------------------------------------
async function renderHistory() {
  var list = byId("history-list");
  if (!list || !currentUser) return;
  list.innerHTML = "";
  try {
    var snap = await getDocs(query(collection(db, "purchases"), where("buyerUid", "==", currentUser.uid)));
    var rows = [];
    snap.forEach(function (d) { rows.push(d.data()); });
    rows.sort(function (a, b) { return b.createdMs - a.createdMs; });

    rows.forEach(function (p) {
      var row = el("article", "item-row purchase-entry");
      row.appendChild(el("span", "purchase-entry-mark", "✓"));
      var details = el("div", "purchase-entry-details");
      details.appendChild(el("strong", "", p.title));
      details.appendChild(el("p", "purchase-entry-meta", formatPrice(p.price) + " · bought from " + p.sellerName + " · " + formatDate(p.createdMs)));
      details.appendChild(el("p", "seller", "Meetup spot: " + p.place));
      if (p.paymentMethod) {
        var methodLabel = p.paymentMethod === "upi" || p.paymentMethod === "upi-demo" ? "UPI" : p.paymentMethod === "cash-meetup" ? "Cash at meetup" : "Other";
        details.appendChild(el("p", "purchase-checkout-method", "Selected method: " + methodLabel + " · no payment processed"));
      }
      row.appendChild(details);
      list.appendChild(row);
    });
    byId("history-empty").hidden = rows.length > 0;
  } catch (error) { showStatus(friendlyError(error), "error"); }
}

// ---------------------------------------------------------------
// Seller history: everything I listed and what sold
// ---------------------------------------------------------------
async function renderSellerHistory() {
  var list = byId("seller-list");
  if (!list || !currentUser) return;
  list.innerHTML = "";
  try {
    var snap = await getDocs(query(collection(db, "listings"), where("sellerUid", "==", currentUser.uid)));
    var mine = [];
    snap.forEach(function (d) { var item = d.data(); item.id = d.id; mine.push(item); });
    mine.sort(function (a, b) { return b.createdMs - a.createdMs; });

    var soldCount = 0, earned = 0;
    mine.forEach(function (l) { if (l.status === "sold") { soldCount++; earned += Number(l.price); } });
    byId("stat-listed").textContent = mine.length;
    byId("stat-active").textContent = mine.length - soldCount;
    byId("stat-sold").textContent = soldCount;
    byId("stat-earned").textContent = formatPrice(earned);

    mine.forEach(function (l) {
      var sold = l.status === "sold";
      var row = el("article", "item-row");
      var heading = el("strong", "", l.title);
      heading.appendChild(el("span", sold ? "badge sold" : "badge", sold ? "Sold" : "Available"));
      row.appendChild(heading);
      row.appendChild(el("p", "", formatPrice(l.price) + " · " + l.category + " · listed " + formatDate(l.createdMs)));
      if (sold) {
        row.appendChild(el("p", "", "Sold to " + l.buyerName + " on " + formatDate(l.soldMs) + " · meet at " + l.place));
      } else {
        var actions = el("div", "row-actions");
        var edit = el("button", "button small secondary", "Edit listing");
        edit.type = "button";
        edit.addEventListener("click", function () { openEditListing(l); });
        actions.appendChild(edit);
        var remove = el("button", "button small danger", "Remove listing");
        remove.type = "button";
        remove.addEventListener("click", async function () {
          if (!confirm("Remove \"" + l.title + "\" from the marketplace?")) return;
          try { await deleteDoc(doc(db, "listings", l.id)); renderSellerHistory(); }
          catch (error) { showStatus(friendlyError(error), "error"); }
        });
        actions.appendChild(remove);
        row.appendChild(actions);
      }
      list.appendChild(row);
    });
    byId("seller-empty").hidden = mine.length > 0;
  } catch (error) { showStatus(friendlyError(error), "error"); }
}

var editingListing = null;
var editUploadedImages = null;

function listingImages(listing) {
  if (Array.isArray(listing.images) && listing.images.length) return listing.images;
  return [listing.image || DEFAULT_IMAGE];
}

function showEditPhotoPreviews(images, title) {
  var box = byId("edit-photo-previews");
  box.innerHTML = "";
  images.forEach(function (src, index) {
    var preview = document.createElement("img");
    preview.className = "preview";
    preview.alt = "Listing photo " + (index + 1) + " for " + title;
    preview.src = src;
    box.appendChild(preview);
  });
}

function openEditListing(listing) {
  if (!currentUser || listing.sellerUid !== currentUser.uid || listing.status !== "available") {
    showStatus("Only your available listings can be edited.", "error");
    return;
  }
  editingListing = listing;
  editUploadedImages = null;
  var form = byId("edit-listing-form");
  form.elements.title.value = listing.title;
  form.elements.price.value = listing.price;
  form.elements.category.value = listing.category;
  form.elements.quality.value = listing.quality || "Good";
  form.elements.seller.value = listing.sellerName || displayName();
  form.elements.place.value = listing.place;
  form.elements.description.value = listing.description;
  form.elements.photo.value = "";
  showEditPhotoPreviews(listingImages(listing), listing.title);
  byId("edit-listing-modal").hidden = false;
  form.elements.title.focus();
}

function setUpEditListingForm() {
  var form = byId("edit-listing-form");
  if (!form) return;

  form.elements.photo.addEventListener("change", async function () {
    var files = Array.prototype.slice.call(this.files);
    if (!files.length) {
      editUploadedImages = null;
      if (editingListing) showEditPhotoPreviews(listingImages(editingListing), editingListing.title);
      return;
    }
    if (files.length > MAX_PHOTOS) {
      showStatus("You can add up to " + MAX_PHOTOS + " photos. The first " + MAX_PHOTOS + " were kept.");
      files = files.slice(0, MAX_PHOTOS);
    }

    try {
      var processed = [];
      var total = 0;
      for (var i = 0; i < files.length; i++) {
        if (files[i].size > 8000000) {
          showStatus("Skipped a photo larger than 8 MB.", "error");
          continue;
        }
        var data = await resizeImage(files[i], 640, 0.7);
        total += data.length;
        processed.push(data);
      }
      if (total > 850000) {
        form.elements.photo.value = "";
        editUploadedImages = null;
        if (editingListing) showEditPhotoPreviews(listingImages(editingListing), editingListing.title);
        showStatus("Those photos are too detailed to save together. Try fewer or simpler photos.", "error");
        return;
      }
      if (!processed.length) {
        editUploadedImages = null;
        if (editingListing) showEditPhotoPreviews(listingImages(editingListing), editingListing.title);
        return;
      }
      editUploadedImages = processed;
      showEditPhotoPreviews(processed, editingListing ? editingListing.title : "listing");
    } catch (error) {
      form.elements.photo.value = "";
      editUploadedImages = null;
      if (editingListing) showEditPhotoPreviews(listingImages(editingListing), editingListing.title);
      showStatus("Could not read one of those images. Try different files.", "error");
    }
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentUser) { location.href = "login.html?next=seller-history.html"; return; }
    if (!editingListing || editingListing.sellerUid !== currentUser.uid || editingListing.status !== "available") {
      showStatus("Only your available listings can be edited.", "error");
      return;
    }
    if (!form.reportValidity()) return;

    var button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      var images = editUploadedImages || listingImages(editingListing);
      await updateDoc(doc(db, "listings", editingListing.id), {
        title: form.elements.title.value.trim(),
        price: Number(form.elements.price.value),
        category: form.elements.category.value,
        quality: form.elements.quality.value,
        sellerName: form.elements.seller.value.trim(),
        place: form.elements.place.value.trim(),
        description: form.elements.description.value.trim(),
        image: images[0] || DEFAULT_IMAGE,
        images: images.length ? images : [DEFAULT_IMAGE]
      });
      byId("edit-listing-modal").hidden = true;
      editingListing = null;
      editUploadedImages = null;
      await renderSellerHistory();
      showStatus("Your listing details were updated.", "success");
    } catch (error) {
      showStatus(friendlyError(error), "error");
    } finally {
      button.disabled = false;
    }
  });
}

// ---------------------------------------------------------------
// Selling: add a new listing to Firestore
// ---------------------------------------------------------------

// Shrink the chosen photo so it fits comfortably inside a Firestore document (limit 1 MB).
function resizeImage(file, maxSide, quality) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onerror = reject;
    reader.onload = function () {
      var img = new Image();
      img.onerror = reject;
      img.onload = function () {
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

var uploadedImages = [];   // Up to MAX_PHOTOS resized photos chosen on the Sell form.
var MAX_PHOTOS = 3;

function setUpSellForm() {
  var form = byId("sell-form");
  if (!form) return;

  // Choose up to 3 photos. Each one is shrunk so the whole listing stays under Firestore's 1 MB limit.
  form.elements.photo.addEventListener("change", async function () {
    var files = Array.prototype.slice.call(this.files);
    var box = byId("photo-previews");
    uploadedImages = [];
    box.innerHTML = "";
    if (files.length === 0) return;
    if (files.length > MAX_PHOTOS) {
      showStatus("You can add up to " + MAX_PHOTOS + " photos. The first " + MAX_PHOTOS + " were kept.");
      files = files.slice(0, MAX_PHOTOS);
    }
    try {
      var total = 0;
      for (var i = 0; i < files.length; i++) {
        if (files[i].size > 8000000) { showStatus("Skipped a photo larger than 8 MB.", "error"); continue; }
        var data = await resizeImage(files[i], 640, 0.7);
        total += data.length;
        uploadedImages.push(data);
        var preview = document.createElement("img");
        preview.className = "preview";
        preview.alt = "Selected photo " + (i + 1);
        preview.src = data;
        box.appendChild(preview);
      }
      if (total > 850000) { // Safety check against the 1 MB document limit.
        uploadedImages = [];
        box.innerHTML = "";
        this.value = "";
        showStatus("Those photos are too detailed to save together. Try fewer or simpler photos.", "error");
      }
    } catch (error) { showStatus("Could not read one of those images. Try different files.", "error"); }
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentUser) { location.href = "login.html?next=sell.html"; return; }
    if (!form.reportValidity()) return;

    var button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await addDoc(collection(db, "listings"), {
        title: form.elements.title.value.trim(),
        price: Number(form.elements.price.value),
        category: form.elements.category.value,
        quality: form.elements.quality.value,
        sellerName: form.elements.seller.value.trim() || displayName(),
        place: form.elements.place.value.trim(),
        description: form.elements.description.value.trim(),
        image: uploadedImages[0] || DEFAULT_IMAGE,        // First photo = the cover photo on cards
        images: uploadedImages.length ? uploadedImages : [DEFAULT_IMAGE],
        sellerUid: currentUser.uid,
        status: "available",
        createdMs: Date.now()
      });
      form.reset();
      form.elements.seller.value = displayName();
      uploadedImages = [];
      byId("photo-previews").innerHTML = "";
      showStatus("Your listing is posted. See it on the Buy page or in your Seller history.", "success");
    } catch (error) { showStatus(friendlyError(error), "error"); }
    button.disabled = false;
  });
}

// ---------------------------------------------------------------
// Inquiries
// ---------------------------------------------------------------
function fillInquiryChoices() {
  var select = byId("inquiry-listing");
  if (!select) return;
  select.innerHTML = "";
  listings
    .filter(function (l) { return l.status === "available" && !isOwn(l); })
    .sort(function (a, b) { return b.createdMs - a.createdMs; })
    .forEach(function (l) {
      var option = el("option", "", l.title + " (" + l.sellerName + ")");
      option.value = l.id;
      select.appendChild(option);
    });
  var wanted = new URLSearchParams(location.search).get("item");
  if (wanted) select.value = wanted;
}

async function renderInquiries() {
  var list = byId("inquiry-list");
  var receivedList = byId("received-list");
  if (!list || !receivedList || !currentUser) return;
  list.innerHTML = "";
  receivedList.innerHTML = "";
  try {
    var sentSnap = await getDocs(query(collection(db, "inquiries"), where("fromUid", "==", currentUser.uid)));
    var sent = [];
    sentSnap.forEach(function (d) { sent.push(d.data()); });
    sent.sort(function (a, b) { return b.createdMs - a.createdMs; });
    sent.forEach(function (q) {
      var row = el("article", "item-row inquiry-message inquiry-sent");
      row.appendChild(el("strong", "", q.listingTitle));
      row.appendChild(el("p", "", q.message));
      row.appendChild(el("p", "seller", "To " + q.sellerName + " · " + formatDate(q.createdMs)));
      list.appendChild(row);
    });
    byId("inquiry-empty").hidden = sent.length > 0;

    var receivedSnap = await getDocs(query(collection(db, "inquiries"), where("sellerUid", "==", currentUser.uid)));
    var received = [];
    receivedSnap.forEach(function (d) { received.push(d.data()); });
    received.sort(function (a, b) { return b.createdMs - a.createdMs; });
    received.forEach(function (q) {
      var row = el("article", "item-row inquiry-message inquiry-received");
      row.appendChild(el("strong", "", q.listingTitle));
      row.appendChild(el("p", "", q.message));
      var meta = el("div", "inquiry-reply-row");
      meta.appendChild(el("p", "seller", "From " + q.fromName + " · " + formatDate(q.createdMs)));
      var email = typeof q.fromEmail === "string" ? q.fromEmail.trim() : "";
      if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        var reply = el("a", "button small secondary", "Reply");
        reply.href = "mailto:" + encodeURIComponent(email).replace(/%40/i, "@")
          + "?subject=" + encodeURIComponent("Re: " + q.listingTitle);
        reply.setAttribute("aria-label", "Reply to " + q.fromName + " by email");
        meta.appendChild(reply);
      }
      row.appendChild(meta);
      receivedList.appendChild(row);
    });
    byId("received-empty").hidden = received.length > 0;
  } catch (error) { showStatus(friendlyError(error), "error"); }
}

function setUpInquiryForm() {
  var form = byId("inquiry-form");
  if (!form) return;
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentUser) { location.href = "login.html?next=inquiries.html"; return; }
    var listing = findListing(form.elements.listing.value);
    if (!listing) { showStatus("That item could not be found. Choose an item from the list.", "error"); return; }
    try {
      await addDoc(collection(db, "inquiries"), {
        fromUid: currentUser.uid, fromName: displayName(), fromEmail: currentUser.email,
        sellerUid: listing.sellerUid, sellerName: listing.sellerName,
        listingId: listing.id, listingTitle: listing.title,
        message: form.elements.message.value.trim(),
        createdMs: Date.now()
      });
      form.reset();
      fillInquiryChoices();
      showStatus("Inquiry sent.", "success");
      renderInquiries();
    } catch (error) { showStatus(friendlyError(error), "error"); }
  });
}

function setUpRequestForm() {
  var form = byId("request-form");
  if (!form) return;
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentUser) {
      location.href = "login.html?next=buy.html";
      return;
    }

    var budget = form.elements.budget.value;
    try {
      await addDoc(collection(db, "requests"), {
        title: form.elements.title.value.trim(),
        category: form.elements.category.value,
        description: form.elements.description.value.trim(),
        budget: budget === "" ? null : Number(budget),
        requesterUid: currentUser.uid,
        requesterName: displayName(),
        status: "open",
        createdMs: Date.now()
      });
      form.reset();
      await loadRequests();
      renderRequests();
      showStatus("Your item request was posted.", "success");
    } catch (error) { showStatus(friendlyError(error), "error"); }
  });
}

function setUpRequestResponseForm() {
  var form = byId("request-response-form");
  if (!form) return;
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!currentUser || !activeRequest) return;
    var button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await addDoc(collection(db, "inquiries"), {
        fromUid: currentUser.uid,
        fromName: displayName(),
        fromEmail: currentUser.email,
        sellerUid: activeRequest.requesterUid,
        sellerName: activeRequest.requesterName,
        listingId: "request-" + activeRequest.id,
        listingTitle: "Request: " + activeRequest.title,
        message: form.elements.message.value.trim(),
        createdMs: Date.now()
      });
      form.reset();
      byId("request-response-modal").hidden = true;
      activeRequest = null;
      showStatus("Message sent. The requester can view it on the Inquiries page.", "success");
    } catch (error) { showStatus(friendlyError(error), "error"); }
    button.disabled = false;
  });
}

// ---------------------------------------------------------------
// Popup open / close
// ---------------------------------------------------------------
function setUpModals() {
  var closeButtons = document.querySelectorAll("[data-close]");
  for (var i = 0; i < closeButtons.length; i++) {
    closeButtons[i].addEventListener("click", function () { byId(this.dataset.close).hidden = true; });
  }
  var modals = document.querySelectorAll(".modal");
  for (var j = 0; j < modals.length; j++) {
    modals[j].addEventListener("click", function (event) { if (event.target === this) this.hidden = true; });
  }
}

// ---------------------------------------------------------------
// Page start-up
// ---------------------------------------------------------------

// Runs once per page load: attach every button / form listener.
function wirePage() {
  if (wired) return;
  wired = true;
  setUpLogoutLink();
  setUpModals();
  setUpLogin();
  setUpSellForm();
  setUpEditListingForm();
  setUpInquiryForm();
  setUpRequestForm();
  setUpRequestResponseForm();
  setUpPurchaseButton();
  setUpCheckoutForm();

  if (page === "buy") {
    byId("search-input").addEventListener("input", renderListings);
    byId("search-form").addEventListener("submit", function (event) { event.preventDefault(); renderListings(); });
    byId("sort").addEventListener("change", renderListings);
    var categoryButtons = document.querySelectorAll(".category-buttons [data-category]");
    for (var i = 0; i < categoryButtons.length; i++) {
      categoryButtons[i].addEventListener("click", function () {
        selectedCategory = this.dataset.category;
          for (var j = 0; j < categoryButtons.length; j++) {
            categoryButtons[j].classList.remove("active");
            categoryButtons[j].setAttribute("aria-pressed", "false");
          }
        this.classList.add("active");
          this.setAttribute("aria-pressed", "true");
        renderListings();
      });
    }
  }
}

// Runs every time the login state changes: (re)load data and redraw.
async function refreshPage() {
  updateNav();
  applyLoginGate();

  // Login page: if already signed in, skip straight on (unless sign-up is still saving).
  if (page === "login" && currentUser && !authBusy) { location.href = nextPage(); return; }

  try {
    if (page === "buy" || page === "inquiries") await loadListings();
    if (page === "buy") {
      renderListings();
      try {
        await loadRequests();
        renderRequests();
      } catch (error) { showStatus(friendlyError(error), "error"); }
    }
    if (page === "sell" && currentUser && byId("sell-form").elements.seller.value === "") byId("sell-form").elements.seller.value = displayName();
    if (page === "inquiries") { fillInquiryChoices(); renderInquiries(); }
    if (page === "history") renderHistory();
    if (page === "seller-history") renderSellerHistory();
  } catch (error) { showStatus(friendlyError(error), "error"); }
}

function startPage() {
  if (!configured) {
    showStatus("Firebase is not set up yet. Open src/firebase-config.js and paste your Firebase web app config.", "error", true);
    return;
  }
  wirePage();
  onAuthStateChanged(auth, function (user) {
    currentUser = user;
    refreshPage();
  });
}

startPage();

// ---------------------------------------------------------------
// OPTIONAL: fill the marketplace with your 9 original sample items.
// 1) Log in on the site  2) open the browser console (F12)  3) type: seedSampleListings()
// They are created as YOUR listings (you can remove them from Seller history).
// ---------------------------------------------------------------
window.seedSampleListings = async function () {
  if (!currentUser) { console.log("Log in first."); return; }
  var img = {
    lab: "https://images.unsplash.com/photo-1581092334651-ddf26d9a09d0?auto=format&fit=crop&w=700&q=80",
    books: "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=700&q=80",
    math: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=700&q=80",
    calc: "https://images.unsplash.com/photo-1587145820266-a5951ee6f620?auto=format&fit=crop&w=700&q=80",
    work: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&w=700&q=80",
    sci: "https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=700&q=80"
  };
  var samples = [
    ["Electrical and Electronics Lab Kit", "Lab equipment", 450, "Srikar", "Science Block", "Breadboard, jumper wires, LEDs, and resistors for electrical engineering practicals.", img.lab],
    ["Constitution of India course reader", "Textbooks", 250, "Sahil", "Library", "Course reader for the Constitution of India and Professional Ethics.", img.books],
    ["Discrete Mathematics textbook", "Textbooks", 300, "Naman", "Academic Block A", "Used textbook with worked examples for discrete mathematics and set theory.", img.math],
    ["Scientific calculator", "Calculators", 700, "Anirudh", "Student Centre", "Working scientific calculator for maths exercises and engineering calculations.", img.calc],
    ["English Communication workbook", "Textbooks", 200, "Priya", "Library", "Workbook with writing, presentation, and discussion exercises.", img.work],
    ["Exploring Science experiment kit", "Lab equipment", 400, "Aarav", "Science Block", "Reusable magnifier and measuring tools for science activities.", img.sci],
    ["Programming in C textbook", "Textbooks", 300, "Naman", "Academic Block A", "Beginner C programming book covering functions, arrays, and pointers.", img.books],
    ["Web Technology guide", "Textbooks", 300, "Sahil", "Library", "A guide to HTML, CSS, and JavaScript for Web Technology.", img.math],
    ["Design Thinking workbook", "Textbooks", 250, "Srikar", "Student Centre", "Workbook for brainstorming, prototyping, and design thinking activities.", img.work]
  ];
  for (var i = 0; i < samples.length; i++) {
    var s = samples[i];
    await addDoc(collection(db, "listings"), {
      title: s[0], category: s[1], price: s[2], sellerName: s[3], place: s[4], description: s[5], image: s[6],
      quality: "Good", sellerUid: currentUser.uid, status: "available", createdMs: Date.now() - i * 1000
    });
  }
  console.log("Added " + samples.length + " sample listings. Refresh the Buy page.");
};
