// windre site: copy buttons on code blocks, and the docs table of contents follows the reader.
(function () {
  var live = document.createElement("p");
  live.setAttribute("aria-live", "polite");
  live.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)";
  document.body.append(live);

  document.querySelectorAll("pre").forEach(function (pre) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "copy";
    b.textContent = "copy";
    b.setAttribute("aria-label", "Copy code");
    b.addEventListener("click", function () {
      var text = pre.querySelector("code").innerText.replace(/\n$/, "");
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = "copied";
        b.setAttribute("data-copied", "");
        live.textContent = "Copied to clipboard";
        setTimeout(function () { b.textContent = "copy"; b.removeAttribute("data-copied"); }, 1600);
      });
    });
    // The button lives in a wrapper, outside the scrolling <pre>, so it stays put while long lines scroll.
    var wrap = document.createElement("div");
    wrap.className = "code";
    pre.replaceWith(wrap);
    wrap.append(pre, b);
  });

  // Landing ruler: each version tick opens the demo straight at that version.
  document.querySelectorAll(".tick[data-go]").forEach(function (t) {
    t.addEventListener("click", function () {
      if (window.windre) window.windre.goTo(t.getAttribute("data-go"));
    });
  });

  // The mobile contents start closed; on wide screens they are a sticky sidebar and always open.
  var details = document.querySelector(".toc details");
  if (details && matchMedia("(min-width: 861px)").matches) details.open = true;

  var links = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
  if (!links.length || !("IntersectionObserver" in window)) return;
  var byId = {};
  links.forEach(function (a) { byId[decodeURIComponent(a.hash.slice(1))] = a; });
  var visible = new Set();
  var mark = function () {
    var heads = links.map(function (a) { return document.getElementById(decodeURIComponent(a.hash.slice(1))); });
    var current = heads.find(function (h) { return visible.has(h.id); });
    if (!current) {
      current = heads.filter(function (h) { return h.getBoundingClientRect().top < 0; }).pop() || heads[0];
    }
    links.forEach(function (a) { a.removeAttribute("aria-current"); });
    byId[current.id].setAttribute("aria-current", "true");
  };
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id); });
    mark();
  }, { rootMargin: "0px 0px -60% 0px" });
  links.forEach(function (a) { var h = document.getElementById(decodeURIComponent(a.hash.slice(1))); if (h) io.observe(h); });
})();
