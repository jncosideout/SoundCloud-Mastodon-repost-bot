import { config } from "dotenv"
config()
const post_frequency = process.env.POST_VISIBILITY_FREQUENCY,
    instance_url = process.env.M_INSTANCE_URL,
    access_token = process.env.M_AUTH_TOKEN,
    DEBUG = process.env.DEBUG,
    FEDIVERSE_SERVER_TYPE = process.env.FEDIVERSE_SERVER_TYPE,
    ACCOUNTS_TO_TAG = process.env.ACCOUNTS_TO_TAG
console.log("Mastodon bot starting...");
import { createRestAPIClient } from "masto"

import fs, { access } from 'fs'
import pkg from "event-stream"
const { split, mapSync } = pkg

var path1, path2, path3, path4;
if (DEBUG == "TRUE") {
    path1 = 'songNumberTEMP.txt'
    path2 = 'scpRepostsTEMP.txt'
    path3 = 'totalSongsNumberTEMP.txt'
    path4 = 'favoriteSongsTEMP.txt'
} else {
    path1 = 'songNumber.txt'
    path2 = 'scpReposts.txt'
    path3 = 'totalSongsNumber.txt'
    path4 = 'favoriteSongs.txt'
}

var songToPost = "",

    songNumber = 0,
    songNumData = [],
    currentSongNumStr = "",
    //in case we fail to post, store the old num
    oldSongNumStr = "",

    i_as_string = "",
    
    totalSongNum = 0,
    totalSongNumData = [],
    totalSongStr = "";    

try {
    songNumData = fs.readFileSync(path1);
    totalSongNumData = fs.readFileSync(path3);
} catch (error) {
    console.log("a READ error occurred, errno=" + error.errno + "\n")
    console.log(error)
    process.exit(error.errno);    
}

if (songNumData.length != 0) {
    songNumData.forEach(i => {
        currentSongNumStr += String.fromCharCode(i);
        oldSongNumStr = currentSongNumStr
    });
} else {
    console.log('songNumData was empty');
    console.log('make sure bot-daemon.js has read access')
    process.exit(1);
}
console.log("song number is: " + songNumData);
// the actual song read will be songNumber + 1
songNumber = parseInt(currentSongNumStr);


if (totalSongNumData.length != 0) {
    totalSongNumData.forEach(i => {
        totalSongStr += String.fromCharCode(i);
    });  
} else {
    console.log('totalSongNumData was empty');
    console.log('make sure bot-daemon.js has read access');
    process.exit(1);
}

console.log("total songs number is: " + totalSongNumData);
totalSongNum = parseInt(totalSongStr);

if (songNumber >= totalSongNum) {
    songNumber = 0;
    console.log('songNumber reset to zero since we reached EOF on last run')
}

const masto = createRestAPIClient({
    url: instance_url,
    accessToken: access_token,
    timeout: 60*1000,  // optional HTTP request timeout in milliseconds to apply to all requests.
})

// get the next songToPost
var i = 0;
const s = fs.createReadStream(path2)
    .pipe(split())
    .pipe(mapSync(function(song) {
                // pause the readstream
                s.pause();
                
                // the stream may read past the end of the file, causing a blank song to be read
                // so to keep the total to not be counted one above the actual total,
                // only increment if not blank
                if (song != '') {
                    i++;
                }

                if (i > songNumber && i_as_string == "") {
                    console.log('songToPost = ' + song);
                    songToPost = song;                   
                    i_as_string = i.toString();
                    s.destroy()
                    return
                } 

                s.resume();                
        })
        .on('error', function(err) {
            console.log('Error occurred, errno=:' + err.errno + '\n', err);
            process.exit(1)
        })
        // on(close) gets called by mapstream.destroy() when song is found, or finished reading list
        .on('close', function(){
            console.log('Finished Reading reposts list, .on(close)');
            currentSongNumStr = i_as_string;
            // find songToPost in favorites list
            // favorite could be a song or artist
            var matchesFavoriteSong = false
            var matchesFavoriteArtist = false
            var lastFavoriteArtistRead = false
            const s1 = fs.createReadStream(path4)
                .pipe(split())
                .pipe(mapSync(function(favorite) {
                        // pause the readstream
                        s1.pause();
                        if (matcher(songToPost, favorite)) {
                            console.log(songToPost + ' matches ' + favorite);
                            matchesFavoriteSong = true
                            s1.destroy()
                            return
                        }
                        s1.resume();
                    })
                    .on('error', function(err) {
                        console.log('Error occurred, errno=:' + err.errno + '\n', err);
                        process.exit(1)
                    })
                    // on(close) gets called by mapstream.destroy() when match is found, or finished reading list
                    .on('close', function(){
                        console.log('Finished Reading favorites list, .on(close)');
                        // finally, toot the new song
                        toot(songToPost, matchesFavoriteSong, matchesFavoriteArtist);
                    })
                );
        })
    );

function matcher(haystack, needle) {
    if (needle == 'ZONZ') { return true }
    // This won't tag all accounts if song is in favorite artists AND was Liked...
    if (needle == '=====================') { lastFavoriteArtistWasRead = true }
    const match = haystack == needle || haystack.toLowerCase().includes(needle.toLowerCase())
    if (match && lastFavoriteArtistWasRead) { matchesFavoriteArtist = false }
    return match
}

function toot(newSong, isFavoriteSong, isFavoriteArtist) {
    var _visibility = songNumber % post_frequency == 0 ? 'public' : 'unlisted'
    if (DEBUG == "TRUE") {
        _visibility = "direct"
    }
    var favoriteText = "for more cool electronic music go here: ⬇️"
    if (isFavoriteSong) {
        favoriteText = "This ones a BANGER 🔥 🎚️ 🎛️ 🎧 🔊\n\n"
    }

    var statusParams = {
        status: "this song came from  my feed on SoundCloud: ⬇️\n\n"
        + newSong + "\n\n" + favoriteText
        + "https://soundcloud.com/sour_cream_pringles" +
        "\n\n" + "#EDM #acid #electro #IDM" + "\n\n" +
        "♬♫♪ ヽ(⌐■_■)ﾉ ♪♫♬",
        visibility: _visibility
    }
    
    var accountsArray = ACCOUNTS_TO_TAG.split(',')
    // if song matched a favorite artist, only tag the primary account
    if (isFavoriteArtist) { accountsArray = accountsArray[0] }

    if (isFavoriteSong) {
        if (FEDIVERSE_SERVER_TYPE == "MASTODON") {
            var statusWithTaggedAccounts = statusParams["status"]
            var tagged = ""
            for (const account of accountsArray) {
                tagged = tagged + "@" + account + " "
            }
            statusWithTaggedAccounts = statusWithTaggedAccounts + "\n\n" + tagged
            statusParams["status"] = statusWithTaggedAccounts
        } else if (FEDIVERSE_SERVER_TYPE == "PLEROMA") {
            statusParams["to"] = accountsArray
        }
    }

    masto.v1.statuses.create.$raw(statusParams)
        .then( function (promiseObject) {
            const data = promiseObject.data,
                headers = promiseObject.headers
            if (data.url) {
                //SUCCESS
                console.log('success! :)')
                console.log(`here is the toot on ${instance_url}:`)
                console.log(`ID: ${data.id} and timestamp: ${data.createdAt}`)
                console.log(data.url)
                console.log("========================")
                // update songNum after posting to Mastodon
                console.log("incrementing songNumber")
                updateSongNum(currentSongNumStr)
            } else {
                console.log("request failed")
                console.log("songNumber not changed: " + oldSongNumStr)
                console.log("headers\n========================")
                for (const pair of headers.entries()) {
                    console.log(`    ${pair[0]}: ${pair[1]}`);
                }
                if (data.error) {
                    console.log("========================")
                    console.log("data.error\n    " + data.error)
                }
                process.exit(1)
            }
        })
        .catch( function (err) {
            //MastoHttpError properties
            const statusCode = err.statusCode,
                    message = err.message,
                    description = err.description,
                    details = err.details,
                    additionalProperties = err.additionalProperties
            console.log("masto post status failed, error = " )
            console.log(message + "\n=======================")
            if (statusCode) {
                console.log(`statusCode= ${statusCode}`)
            }
            if (description) {
                console.log(description + "\n=======================")
            }
            if (details) {
                console.log(details + "\n=======================")
            }
            if (additionalProperties) {
                if (additionalProperties.errors) {
                    console.log(additionalProperties.errors.detail + "\n=======================")
                }
            }
            console.log(err.stack)
            console.log("songNumber not changed:" + oldSongNumStr)
            process.exit(1)
        })
}

function updateSongNum(currentSongNumStr) {
    try {
        fs.writeFileSync(path1, currentSongNumStr);
        console.log('songNumber changed to ' + currentSongNumStr); 
    } catch(error) {
        console.log("a WRITE error occurred, errno=" + error.errno + "\n")
        console.log(error)
        process.exit(1)
    }
}
