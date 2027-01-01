package uk.co.truoffers.business.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import uk.co.truoffers.business.AppContainer
import uk.co.truoffers.business.core.shortDate
import uk.co.truoffers.business.data.remote.InviteBody
import uk.co.truoffers.business.data.remote.MemberDto
import uk.co.truoffers.business.data.remote.RoleBody
import uk.co.truoffers.business.data.remote.TeamDto
import uk.co.truoffers.business.data.remote.apiCall
import uk.co.truoffers.business.ui.LoadModel
import uk.co.truoffers.business.ui.LocalApp
import uk.co.truoffers.business.ui.Nav
import uk.co.truoffers.business.ui.components.AskSheet
import uk.co.truoffers.business.ui.components.Badge
import uk.co.truoffers.business.ui.components.BigButton
import uk.co.truoffers.business.ui.components.ButtonLook
import uk.co.truoffers.business.ui.components.Divider
import uk.co.truoffers.business.ui.components.Field
import uk.co.truoffers.business.ui.components.Loaded
import uk.co.truoffers.business.ui.components.Page
import uk.co.truoffers.business.ui.components.Segments
import uk.co.truoffers.business.ui.components.SettingRow
import uk.co.truoffers.business.ui.components.Sheet
import uk.co.truoffers.business.ui.current
import uk.co.truoffers.business.ui.listen
import uk.co.truoffers.business.ui.screenModel
import uk.co.truoffers.business.ui.theme.Tone
import uk.co.truoffers.business.ui.theme.Type

class TeamModel(private val app: AppContainer, private val id: String) : LoadModel<TeamDto>({ app.api.team(id) }) {
    private fun change(name: String, done: String, block: suspend () -> Unit) = act(name) {
        apiCall { block() }
        reload()
        say(done)
    }

    fun invite(email: String, role: String, onSent: () -> Unit) = change("invite", "Invitation sent. It works for 7 days.") {
        app.api.invite(id, InviteBody(email.trim(), role))
        onSent()
    }

    fun cancelInvite(invite: String) = change("cancel", "Invitation cancelled") { app.api.cancelInvite(id, invite) }
    fun setRole(member: MemberDto, role: String) = change("role", "${member.name ?: "They"} can now work as ${roleName(role).lowercase()}") { app.api.changeRole(id, member.userId, RoleBody(role)) }
    fun remove(member: MemberDto) = change("remove", "Removed from the team") { app.api.removeMember(id, member.userId) }

    fun leave(userId: String, nav: Nav) = act("leave") {
        apiCall { app.api.removeMember(id, userId) }
        nav.restart()
    }
}

private fun roleName(role: String) = if (role == "owner") "Owner" else "Staff"

@Composable
fun TeamScreen(nav: Nav) {
    val app = LocalApp.current
    val shop = app.shops.current.collectAsStateWithLifecycle().value?.business ?: return
    val me = app.session.user.collectAsStateWithLifecycle().value?.id
    val model = screenModel("team ${shop.id}") { TeamModel(it, shop.id) }
    val busy = model.listen()
    val load = model.current()
    val owner = load.value?.myRole == "owner"
    var email by rememberSaveable { mutableStateOf("") }
    var role by rememberSaveable { mutableStateOf("staff") }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var invite by rememberSaveable { mutableStateOf<String?>(null) }

    Page(
        "Team",
        nav::back,
        gap = 24.dp,
        bottom = if (!owner) null else ({
            BigButton("Send invitation", { if (isEmail(email)) model.invite(email, role) { email = "" } else problem = "Type their email address" }, busy = busy == "invite")
        }),
    ) {
        Loaded(load, model::retry) { team ->
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                for (member in team.members) MemberRow(member, member.userId == me, onClick = if (owner || member.userId == me) ({ opened = member.userId }) else null)
            }
            if (team.invites.isNotEmpty()) {
                Column {
                    for (waiting in team.invites) SettingRow(waiting.email, detail = "Invited as ${roleName(waiting.role).lowercase()}, until ${shortDate(waiting.expiresAt)}", divider = waiting != team.invites.last(), onClick = if (owner) ({ invite = waiting.id }) else null)
                }
            }
            if (owner) {
                Divider()
                Text("Invite someone", style = Type.Bold18)
                Field(email, { email = it.take(200); problem = null }, label = "Email", placeholder = "name@example.com", error = problem, keyboard = KeyboardOptions(keyboardType = KeyboardType.Email, autoCorrectEnabled = false, imeAction = ImeAction.Done))
                Segments(listOf("staff" to "Staff", "owner" to "Owner"), role, { role = it })
            }
            Text("Staff post and edit offers and the shop page. Owners also handle the plan, promotions and team.", style = Type.Text14)
        }
    }

    val member = load.value?.members?.firstOrNull { it.userId == opened }
    if (member != null && member.userId == me) {
        AskSheet("Leave ${shop.name}?", "You won’t see it here any more.", "Leave the team", { model.leave(member.userId, nav) }, { opened = null }, no = "Stay", danger = true)
    } else if (member != null) {
        val other = if (member.role == "owner") "staff" else "owner"
        Sheet(member.name ?: member.email.orEmpty(), { opened = null }, subtitle = member.email) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                BigButton(if (other == "owner") "Make them an owner" else "Make them staff", { model.setRole(member, other); opened = null }, look = ButtonLook.PAPER)
                BigButton("Remove from the team", { model.remove(member); opened = null }, look = ButtonLook.DANGER)
            }
        }
    }
    load.value?.invites?.firstOrNull { it.id == invite }?.let { waiting ->
        AskSheet("Cancel this invitation?", "The link we emailed to ${waiting.email} stops working.", "Cancel it", { model.cancelInvite(waiting.id) }, { invite = null }, no = "Keep it", danger = true)
    }
}

@Composable
private fun MemberRow(member: MemberDto, me: Boolean, onClick: (() -> Unit)?) {
    val name = member.name ?: member.email ?: "Someone"
    Row(
        Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(52.dp).background(Tone.Green, CircleShape), contentAlignment = Alignment.Center) {
            Text(name.take(1).uppercase(), style = Type.Bold20, color = Tone.White)
        }
        Column(Modifier.weight(1f).padding(vertical = 2.dp)) {
            Text(if (me) "$name (you)" else name, style = Type.Bold17)
            Text(shortDate(member.addedAt).let { if (it.isEmpty()) member.email.orEmpty() else "Joined $it" }, style = Type.Text14)
        }
        Badge(roleName(member.role), Tone.Mint, Tone.Green)
    }
}
