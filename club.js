"use strict";
let clubPage = "",
  filters = { period: "All Time", metric: "xp", friends: false },
  searchText = "",
  personCode = "";
const clubSend = (op, params = {}) => send("club", { op, ...params });
const choose = (v, label, selected) =>
  '<option value="' +
  esc(v) +
  '" ' +
  (v === selected ? "selected" : "") +
  ">" +
  esc(label) +
  "</option>";
function playerCard(p, name, code) {
  return (
    '<div class="passport"><small>' +
    esc(code) +
    "</small><h3>" +
    esc(name) +
    "</h3><strong>" +
    esc(p.title) +
    " · Level " +
    p.level +
    '</strong><progress value="' +
    (p.xp - p.base) +
    '" max="' +
    (p.next - p.base) +
    '"></progress><span>' +
    p.xp.toLocaleString("en-US") +
    " XP · " +
    (p.next - p.xp) +
    " to next level</span><p>" +
    p.pins.map((n) => "✦ " + esc(n)).join(" · ") +
    "</p></div>"
  );
}
function numbers(p, rank) {
  return (
    '<div class="metrics">' +
    Object.entries({
      Rank: rank ? "#" + rank : "—",
      Duels: p.wins + p.losses + p.draws,
      "Win rate":
        Math.round((100 * p.wins) / Math.max(1, p.wins + p.losses + p.draws)) +
        "%",
      Wins: p.wins,
      Losses: p.losses,
      Draws: p.draws,
      Streak: p.streak,
      "Best streak": p.best,
      Fruit: p.fruit,
      "Longest snake": p.length,
      "Solo best": p.solo,
      Skin: p.skin,
    })
      .map(
        ([name, v]) => "<div>" + name + "<strong>" + esc(v) + "</strong></div>",
      )
      .join("") +
    "</div>"
  );
}
function updateClub(c) {
  const old = data.club;
  data.club = c;
  $("#account").textContent =
    data.profile.icon + " " + data.profile.name + " · Lv " + c.level;
  const n = c.mail.filter((x) => !x.read).length;
  $("#bell").textContent = "🔔" + (n ? " " + n : "");
  $("#bell").classList.toggle("unread", n > 0);
  if (old && old.level < c.level) {
    notify("Level up · " + c.title + " " + c.level);
    if (!reduced.matches)
      $("#notice").animate(
        [
          { transform: "translate(-50%,12px)", opacity: 0 },
          { transform: "translate(-50%,0)", opacity: 1 },
        ],
        { duration: 350 },
      );
  } else if (c.mail[0] && !c.mail[0].read && c.mail[0].at !== old?.mail[0]?.at)
    notify(c.mail[0].text);
  if (dialog.open && $("#community") && clubPage !== "report")
    openClub(clubPage);
}
const missionLabel = (k) =>
  ({
    duels: "Complete duels",
    wins: "Win duels",
    fruit: "Eat fruit",
    all: "Complete daily challenges",
  })[k];
function openClub(view, code) {
  if (!data) return login();
  const idFromMail = dialog.open && clubPage === "mail" && !!$("#community");
  clubPage = view;
  const c = data.club;
  if (code) personCode = code;
  const names = {
    friends: "Friends",
    person: "Player profile",
    ranking: "Rankings",
    mail: "Notifications",
    medals: "Achievements",
    tasks: "Challenges",
    skins: "Snake skins",
    report: "Report player",
  };
  const shell = (html) =>
    modal(
      names[view],
      '<div id="community">' +
        (view === "friends" && (idFromMail || $("#fromMail"))
          ? '<div id="fromMail">' +
            btn("mail", "← Back to Notifications") +
            "</div>"
          : "") +
        html +
        "</div>",
    );
  if (["friends", "person", "ranking"].includes(view)) {
    if (
      !dialog.open ||
      !$("#directory") ||
      $("#directory").dataset.view !== view
    ) {
      const controls =
        view === "ranking"
          ? '<div class="controls"><select id="period" aria-label="Period">' +
            ["Daily", "Weekly", "Monthly", "All Time"]
              .map((k) => choose(k, k, filters.period))
              .join("") +
            '</select><select aria-label="Category" id="metric">' +
            Object.entries({
              xp: "Highest XP",
              wins: "Most wins",
              best: "Best win streak",
              solo: "Highest solo score",
              fruit: "Most fruit",
            })
              .map(([k, v]) => choose(k, v, filters.metric))
              .join("") +
            '</select><select id="scope" aria-label="Scope">' +
            choose("all", "Global", filters.friends ? "" : "all") +
            choose("friends", "Friends", filters.friends ? "friends" : "") +
            "</select></div><p>UTC · Public games and solo scores. Older Free Duels are excluded.</p>"
          : view === "friends"
            ? "<small>YOUR ID · " +
              c.code +
              '</small><form id="lookup"><input aria-label="Find a player" placeholder="Display name or SD-ID" maxlength="40" value="' +
              esc(searchText) +
              '"><button class="lime">Search</button></form>' +
              btn("contacts", "My friends & requests") +
              btn("inviteLink", "Invitation link")
            : "";
      shell(
        controls +
          '<div id="directory" data-view="' +
          view +
          '">Loading…</div>',
      );
      if ($("#lookup"))
        $("#lookup").onsubmit = (e) => {
          e.preventDefault();
          searchText = $("#lookup input").value.trim();
          openClub("friends");
        };
      if ($("#period"))
        for (const el of document.querySelectorAll(".controls select"))
          el.onchange = () => {
            filters = {
              period: $("#period").value,
              metric: $("#metric").value,
              friends: $("#scope").value === "friends",
            };
            openClub("ranking");
          };
    }
    clubSend("browse", {
      view,
      query: searchText,
      code: view === "person" ? personCode : c.code,
      ...(view === "ranking" ? filters : {}),
    });
    return;
  }
  if (view === "report")
    return shell(
      "<label>Report " +
        esc(personCode) +
        '<textarea id="issue" maxlength="300"></textarea></label>' +
        btn("submitReport", "Submit report", "lime"),
    );
  if (view === "mail")
    return shell(
      btn("mark", "Mark all read") +
        btn("friends", "Friends") +
        btn("support:mail", "Support") +
        lines(
          c.mail,
          (x) =>
            "<small>" +
            (x.read ? "" : "● ") +
            new Date(x.at).toLocaleString("en-US") +
            "</small><p>" +
            esc(x.text) +
            "</p>" +
            (x.from ? btn("person:" + x.from, "View player") : ""),
        ),
    );
  if (view === "skins") {
    shell(
      '<p>Both colors keep the same pattern. All skins are free to unlock.</p><div class="catalog">' +
        c.skins
          .filter((x) => !c.options.disabled.includes(x.name))
          .map(
            (x) =>
              '<div class="item"><canvas width="320" height="120" aria-label="' +
              x.name +
              ' preview"></canvas><strong>' +
              x.name +
              "</strong>" +
              (x.level > c.level
                ? "<em>Level " + x.level + "</em>"
                : x.name === c.skin
                  ? "<small>Equipped</small>"
                  : btn("equip:" + x.name, "Equip")) +
              "</div>",
          )
          .join("") +
        "</div>",
    );
    document.querySelectorAll(".item canvas").forEach((el) => {
      const g = el.getContext("2d");
      for (let i = 0; i < 2; i++) {
        g.save();
        g.scale(1.55, 1.55);
        const body = Array.from({ length: 6 }, (_, j) => ({
          x: 5.9 - j,
          y: i ? 1.35 : 0.2,
        }));
        g.strokeStyle = i ? "#ff465f" : "#249aff";
        g.lineWidth = 20;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(42, body[0].y * 30 + 15);
        g.lineTo(192, body[0].y * 30 + 15);
        g.stroke();
        pattern(g, body, el.getAttribute("aria-label").split(" ")[0], i);
        g.restore();
      }
    });
    return;
  }
  if (view === "medals")
    return shell(
      "<p>Pin up to three medals to your profile.</p>" +
        lines(
          c.medals.filter((x) => !c.options.disabled.includes(x[0])),
          ([name, key, min]) =>
            "<strong>✦ " +
            name +
            "</strong><em>" +
            {
              best: "Best streak",
              length: "Snake length",
              duels: "Completed duels",
              wins: "Wins",
              level: "Level",
              fruit: "Fruit",
            }[key] +
            " · " +
            c[key] +
            " / " +
            min +
            "</em>" +
            (c.awards.includes(name)
              ? btn(
                  "pin:" + name,
                  c.pins.includes(name) ? "Unpin" : "Pin",
                  c.pins.includes(name) ? "lime" : "",
                )
              : ""),
        ),
    );
  shell(
    "<p>Automatic XP rewards · Resets at midnight UTC, weekly on Monday. Private games and abandoned runs do not earn challenge rewards.</p>" +
      ["Daily", "Weekly"]
        .map(
          (period) =>
            "<h3>" +
            period +
            "</h3>" +
            lines(
              c.tasks.filter((t) => t.period === period),
              (x) =>
                "<strong>" +
                missionLabel(x.key) +
                "</strong> · " +
                (x.done
                  ? "✓ Earned"
                  : Math.min(x.count, x.goal) + " / " + x.goal) +
                " · +" +
                x.reward +
                ' XP<progress max="' +
                x.goal +
                '" value="' +
                (x.done ? x.goal : x.count) +
                '"></progress>',
            ),
        )
        .join(""),
  );
}
function directoryResult(m) {
  const target = $("#directory");
  if (!dialog.open || !target || target.dataset.view !== m.view) return;
  const link = (x) =>
    btn("person:" + x.code, esc(x.icon + " " + x.name) + " · Lv " + x.level);
  if (m.view === "ranking") {
    target.innerHTML =
      "<strong>Your rank · " +
      (m.me.rank ? "#" + m.me.rank : "Unranked") +
      " · " +
      m.me.score +
      "</strong>" +
      lines(
        m.list,
        (x) =>
          '<div class="standing place' +
          x.rank +
          '"><b>#' +
          x.rank +
          "</b>" +
          link(x) +
          "<strong>" +
          x.score +
          "</strong></div>",
      );
    return;
  }
  function actions(x) {
    const act = (op, label, style) => btn(op + ":" + x.code, label, style);
    if (x.self) return "";
    if (x.rel === "blocked") return act("unblock", "Unblock");
    if (x.rel === "received")
      return act("acceptFriend", "Accept", "lime") + act("remove", "Decline");
    if (x.rel === "sent") return act("remove", "Cancel request");
    if (x.rel === "friend")
      return (
        (x.status === "Invited"
          ? act("join", "Accept free duel", "lime")
          : x.status === "Online"
            ? act("challenge", "Invite to Free Duel", "lime")
            : "") +
        act("phrase", "Message") +
        act("remove", "Remove")
      );
    return act("request", "Add friend");
  }
  if (m.view === "person") {
    const x = m.person;
    target.innerHTML =
      (x?.public
        ? playerCard(x.public, x.name, x.code) +
          numbers(x.public, x.rank) +
          actions(x) +
          (!x.self
            ? btn("ignore:" + x.code, "Block") +
              btn("report:" + x.code, "Report")
            : "")
        : "Player unavailable.") + btn("friends", "Friends");
    return;
  }
  target.innerHTML = lines(
    m.list,
    (x) =>
      link(x) +
      "<em>" +
      esc(x.code + " · " + (x.status || x.rel || x.title)) +
      "</em>" +
      actions(x),
  );
  if (!m.list.length && !searchText)
    target.innerHTML =
      "<p>Search by name or player ID to add your first friend.</p>";
}
function pattern(g, body, skin, i) {
  if (!skin || skin === "Classic") return;
  g.save();
  g.lineWidth = 2.5;
  body.slice(1).forEach(({ x, y }, j) => {
    g.save();
    g.translate(x * 30 + 15, y * 30 + 15);
    g.fillStyle = g.strokeStyle = i ? "#ffd6cb" : "#b7f6ff";
    g.beginPath();
    switch (skin) {
      case "Neon":
        g.shadowBlur = 10;
        g.shadowColor = g.fillStyle;
        g.arc(0, 0, 7, 0, 7);
        break;
      case "Metallic":
        g.fillStyle = "#fff9";
        g.fillRect(-8, -6, 16, 4);
        g.strokeStyle = "#11244399";
        g.moveTo(-7, 5);
        g.lineTo(7, 5);
        break;
      case "Crystal":
        g.rotate(Math.PI / 4);
        g.fillRect(-5, -5, 10, 10);
        break;
      case "Electric":
        g.moveTo(-7, 4);
        g.lineTo(1, -7);
        g.lineTo(-1, 6);
        g.lineTo(7, -4);
        break;
      case "Dragon":
        for (let a = -6; a <= 6; a += 6) {
          g.moveTo(a - 4, -6);
          g.lineTo(a, 3);
          g.lineTo(a + 4, -6);
        }
        break;
      case "Cyber":
        g.strokeRect(-6, -6, 12, 12);
        g.fillRect(-2, -2, 4, 4);
        break;
      case "Galaxy":
        g.fillStyle = "#442481";
        g.arc(0, 0, 8, 0, 7);
        g.fill();
        g.fillStyle = "white";
        g.fillRect(j % 2 ? 2 : -4, -3, 3, 3);
        break;
      case "Legendary":
        g.strokeStyle = "#ffe28c";
        for (let n = 0; n <= 10; n++) {
          const r = n % 2 ? 4 : 9;
          g.lineTo(
            r * Math.sin((n * Math.PI) / 5),
            -r * Math.cos((n * Math.PI) / 5),
          );
        }
        break;
    }
    g.stroke();
    g.restore();
  });
  g.restore();
}

function clubClick(a, id) {
  if (
    ![
      "friends",
      "contacts",
      "inviteLink",
      "person",
      "tasks",
      "skins",
      "medals",
      "mail",
      "mark",
      "equip",
      "pin",
      "report",
      "submitReport",
      "phrase",
      "say",
      "acceptFriend",
      "unblock",
      "request",
      "remove",
      "join",
      "challenge",
      "ignore",
      "inbox",
      "toggleItem",
      "editTask",
      "adjustXP",
      "publish",
    ].includes(a)
  )
    return false;
  if (!data) {
    login();
    return true;
  }
  switch (a) {
    case "inviteLink":
      dialog.close();
      home();
      $('[data-a="invite"]').click();
      break;
    case "inbox":
      dialog.close();
      $('footer [data-a="support"]').click();
      break;
    case "contacts":
      searchText = "";
      $("#lookup input").value = "";
      openClub("friends");
      break;
    case "mark":
      clubSend("read");
      break;
    case "equip":
      clubSend("skin", { item: id });
      break;
    case "pin":
      clubSend("pin", { item: id });
      break;
    case "phrase":
      personCode = id;
      modal(
        "Quick message",
        data.club.phrases.map((v, i) => btn("say:" + i, v, "primary")).join(""),
      );
      break;
    case "say":
      clubSend("message", { code: personCode, text: data.club.phrases[id] });
      openClub("friends");
      break;
    case "submitReport":
      if ($("#issue").value.trim()) {
        clubSend("report", { code: personCode, text: $("#issue").value });
        dialog.close();
      }
      break;
    case "acceptFriend":
    case "request":
    case "unblock":
    case "remove":
    case "join":
    case "challenge":
    case "ignore":
      if (["remove", "ignore"].includes(a) && !confirm("Confirm this change?"))
        break;
      clubSend(a === "acceptFriend" ? "accept" : a, { code: id });
      if (a === "ignore") openClub("friends");
      break;
    case "toggleItem":
      clubSend("toggle", { item: id });
      break;
    case "editTask":
      clubSend("mission", {
        index: +id,
        goal: +$("#goal" + id).value,
        reward: +$("#reward" + id).value,
      });
      break;
    case "adjustXP":
      if (confirm("Record this XP adjustment in the security log?"))
        clubSend("adjust", {
          code: $("#targetCode").value,
          delta: +$("#xpDelta").value,
        });
      break;
    case "publish":
      if (
        $("#announcement").value.trim() &&
        confirm("Publish to all active accounts?")
      )
        clubSend("announce", { text: $("#announcement").value });
      break;
    default:
      openClub(a, id);
  }
  return true;
}
function clubAdmin(a) {
  const c = data.club;
  const toggles = (list) =>
    lines(
      list,
      (x) =>
        esc(x) +
        " " +
        btn(
          "toggleItem:" + x,
          c.options.disabled.includes(x) ? "Enable" : "Disable",
        ),
    );
  return {
    "XP & Levels":
      '<label>Player<select id="targetCode">' +
      a.progression
        .map((p) =>
          choose(
            p.code,
            p.name + " · " + p.code + " · Lv " + p.level + " · " + p.xp + " XP",
          ),
        )
        .join("") +
      '</select></label><label>Signed XP adjustment<input type="number" id="xpDelta"></label>' +
      btn("adjustXP", "Apply adjustment"),
    Skins: toggles(c.skins.slice(1).map((x) => x.name)),
    Achievements: toggles(c.medals.map((x) => x[0])),
    Challenges: lines(
      c.options.missions,
      ([period, key, goal, reward], i) =>
        "<strong>" +
        period +
        " · " +
        missionLabel(key) +
        '</strong><div class="controls"><label>Goal<input id="goal' +
        i +
        '" type="number" min="1" value="' +
        goal +
        '" ' +
        (key === "all" ? "readonly" : "") +
        '></label><label>XP<input id="reward' +
        i +
        '" type="number" min="1" value="' +
        reward +
        '"></label>' +
        btn("editTask:" + i, "Save") +
        "</div>",
    ),
    Announcements:
      '<label>Announcement<textarea id="announcement" maxlength="300"></textarea></label>' +
      btn("publish", "Publish to players", "lime"),
    Rankings:
      "<p>Lifetime progression, including adjustments. Review unusual results with Security Logs.</p>" +
      lines(a.progression, (p) =>
        esc(
          p.name +
            " · " +
            p.code +
            " · " +
            p.xp +
            " XP · " +
            p.wins +
            " wins · " +
            p.best +
            " best streak",
        ),
      ),
  };
}

setInterval(() => {
  if (
    dialog.open &&
    ready &&
    data &&
    $("#directory")?.dataset.view === "friends" &&
    !$("#lookup")?.contains(document.activeElement)
  )
    openClub("friends");
}, 10000);
