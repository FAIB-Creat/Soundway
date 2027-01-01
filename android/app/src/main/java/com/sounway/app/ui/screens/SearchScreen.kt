package com.sounway.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.MoodCategory
import com.sounway.app.core.Track
import com.sounway.app.links.ExternalLinkParser
import com.sounway.app.ui.components.ArtworkImage
import com.sounway.app.ui.components.LoadingDots
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(
    query: String,
    isSearching: Boolean,
    results: List<Track>,
    recentSearches: List<String>,
    currentTrackKey: String?,
    onQueryChange: (String) -> Unit,
    onSubmitQuery: (String) -> Unit,
    onPasteLink: () -> Unit,
    onSelectMood: (MoodCategory) -> Unit,
    onClearHistory: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onAddTrackToPlaylist: (Track) -> Unit,
    modifier: Modifier = Modifier,
) {
    val parsedLink = if (query.isNotBlank()) ExternalLinkParser.parse(query) else null

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black)
            .padding(horizontal = 16.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        Text(
            text = "Cari",
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold,
            color = OledColors.PrimaryText,
        )
        Spacer(Modifier.height(12.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.BorderStrong, RoundedCornerShape(16.dp))
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = SoundwayIcons.Search,
                contentDescription = null,
                tint = OledColors.SecondaryText,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.width(10.dp))
            Box(modifier = Modifier.weight(1f)) {
                if (query.isEmpty()) {
                    Text(
                        text = "Judul lagu, artis, atau tempel tautan...",
                        fontSize = 14.sp,
                        color = OledColors.TertiaryText,
                    )
                }
                BasicTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    singleLine = true,
                    cursorBrush = SolidColor(OledColors.PrimaryText),
                    textStyle = TextStyle(color = OledColors.PrimaryText, fontSize = 14.sp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { onSubmitQuery(query) }),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (isSearching) {
                LoadingDots()
            } else if (query.isNotEmpty()) {
                IconButton(onClick = { onQueryChange("") }, modifier = Modifier.size(32.dp)) {
                    Icon(
                        imageVector = SoundwayIcons.Close,
                        contentDescription = "Hapus",
                        tint = OledColors.SecondaryText,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }

        if (parsedLink != null) {
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(OledColors.SurfaceHigh)
                    .border(1.dp, OledColors.BorderStrong, CircleShape)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = parsedLink.platform.label,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.PrimaryText,
                )
                Text(
                    text = parsedLink.searchQuery,
                    fontSize = 11.sp,
                    color = OledColors.SecondaryText,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Spacer(Modifier.height(14.dp))

        if (query.isBlank()) {
            LazyColumn(
                contentPadding = PaddingValues(bottom = 180.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(OledColors.SurfaceHigh)
                            .border(1.dp, OledColors.Border, RoundedCornerShape(18.dp))
                            .clickable(onClick = onPasteLink)
                            .padding(horizontal = 14.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Buka dari Tautan",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = OledColors.PrimaryText,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = "Tempel tautan Spotify, Apple Music, atau YouTube Music",
                                fontSize = 12.sp,
                                color = OledColors.SecondaryText,
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(OledColors.PrimaryText)
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        ) {
                            Text(
                                text = "Tempel Tautan",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = OledColors.Black,
                            )
                        }
                    }
                }

                if (recentSearches.isNotEmpty()) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Riwayat Pencarian", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
                            Text(
                                text = "Hapus",
                                fontSize = 12.sp,
                                color = OledColors.SecondaryText,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable(onClick = onClearHistory)
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            )
                        }
                        Spacer(Modifier.height(10.dp))
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            recentSearches.forEach { term ->
                                Text(
                                    text = term,
                                    fontSize = 12.sp,
                                    color = OledColors.PrimaryText,
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(OledColors.SurfaceHigh)
                                        .border(1.dp, OledColors.Border, CircleShape)
                                        .clickable {
                                            onQueryChange(term)
                                            onSubmitQuery(term)
                                        }
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                )
                            }
                        }
                    }
                }

                item {
                    Text(
                        text = "Jelajahi Mood",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = OledColors.PrimaryText,
                    )
                    Spacer(Modifier.height(10.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        MoodCategory.entries.chunked(2).forEach { pair ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                pair.forEach { mood ->
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(54.dp)
                                            .clip(RoundedCornerShape(16.dp))
                                            .background(OledColors.SurfaceHigh)
                                            .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                                            .clickable { onSelectMood(mood) }
                                            .padding(horizontal = 14.dp),
                                        contentAlignment = Alignment.CenterStart,
                                    ) {
                                        Text(
                                            text = mood.label,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = OledColors.PrimaryText,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                if (pair.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        } else if (results.isEmpty() && !isSearching) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Tidak ada hasil untuk \"$query\"", fontSize = 13.sp, color = OledColors.SecondaryText)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(bottom = 180.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                results.firstOrNull()?.let { top ->
                    item {
                        Text("Teratas", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = OledColors.PrimaryText)
                        Spacer(Modifier.height(6.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(20.dp))
                                .background(OledColors.SurfaceHigh)
                                .border(1.dp, OledColors.BorderStrong, RoundedCornerShape(20.dp))
                                .clickable { onPlayTrack(top, results) }
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ArtworkImage(
                                url = top.artworkUrl,
                                contentDescription = top.title,
                                maxPx = 240,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.size(64.dp),
                            )
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = top.title,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = OledColors.PrimaryText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = top.artist,
                                    fontSize = 13.sp,
                                    color = OledColors.SecondaryText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .size(40.dp)
                                    .clip(CircleShape)
                                    .background(OledColors.PrimaryText),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = SoundwayIcons.Play,
                                    contentDescription = "Putar",
                                    tint = OledColors.Black,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        Text("Lagu (${results.size})", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = OledColors.PrimaryText)
                    }
                }

                itemsIndexed(results, key = { idx, t -> "${t.id}_$idx" }) { _, track ->
                    TrackListRow(
                        track = track,
                        isActive = track.canonicalKey == currentTrackKey,
                        onClick = { onPlayTrack(track, results) },
                        onMoreClick = { onAddTrackToPlaylist(track) },
                    )
                }
            }
        }
    }
}
