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

import fs from 'fs'
import pkg from "event-stream"
const { split, mapSync } = pkg

var path1, path2, path3, path4, path5;
if (DEBUG == "TRUE") {
    path1 = 'songNumberTEMP.txt'
    path2 = 'scpRepostsTEMP.txt'
    path3 = 'totalSongsNumberTEMP.txt'
    path4 = 'favoriteSongsTEMP.txt',
    path5 = "Fav_ArtistsTEMP.csv"
} else {
    path1 = 'songNumber.txt'
    path2 = 'scpReposts.txt'
    path3 = 'totalSongsNumber.txt'
    path4 = 'favoriteSongs.txt',
    path5 = "Fav_Artists.csv"
}

var songToPost = "",

    songNumber = 0,
    songNumData = [],
    currentSongNumStr = "",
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

// Reads a file line-by-line, hands each line to onCheck, then calls onClose.
// onCheck returns true to stop reading (destroys the stream, which still fires 'close').
// onError is optional; defaults to the original log + process.exit(1) behavior.
function readAndCheck(filePath, onCheck, onClose, onError = defaultOnError) {
    // source read stream so error handling can live here
    const src = fs.createReadStream(filePath)
        .on('error', onError);      // catches ENOENT/EACCES/... from the fs stream itself

    const s = src
        .pipe(split())
        .pipe(mapSync(function (item) {
            // pause the readstream
            s.pause();

            if (onCheck(item)) {
                s.destroy();      // -> 'close' fires on the piped stream, -> onClose() -> next file
                src.destroy();
                return;           // NOTE: always return undefined here (see note in commit message)
            }

            s.resume();
        }))
        .on('error', onError)
        // on(close) gets called by mapstream.destroy() when the item is found,
        // or when the list finished reading
        .on('close', function () {
            onClose();
        });
}


// the original behavior, now reusable and overridable
function defaultOnError(err) {
    console.log('Error occurred, errno=:' + err.errno + '\n', err);
    process.exit(1);
}

// Runs each step's file in order, starting the next read from the previous file's onClose.
// Note: shifts in place — pass steps.slice() if you need to reuse the array.
function runSteps(steps, onDone, onError = defaultOnError) {
    const step = steps.shift();
    if (!step) {          // nothing left to read
        onDone();
        return;
    }

    if (typeof step.onCheck !== 'function') {
        throw new TypeError('step.onCheck for path:"' + step.path + '" is not a function');
    }
    if (step.after && typeof step.after !== 'function') {
        throw new TypeError('step.after for path:"' + step.path + '" is not a function');
    }

    readAndCheck(
        step.path,
        step.onCheck,
        function () {
            console.log('Finished Reading ' + step.path + ', .on(close)');
            if (step.after) step.after();
            runSteps(steps, onDone, onError);   // recursive call straight out of onClose
        },
        step.onError ?? onError
    );
}

// counter for next songToPost
var i = 0;
var matchesFavoriteSong = false;
var matchesFavoriteArtist = false;

var steps = [
        {
            path: path2,
            after: function () { currentSongNumStr = i.toString(); },
            onCheck: function (song) {
                // the stream may read past the end of the file, causing a blank song to be read
                // so to keep the total to not be counted one above the actual total,
                // only increment if not blank
                if (song != '') {
                    i++;
                }

                if (i > songNumber) {
                    console.log('songToPost = ' + song);
                    songToPost = song;
                    return true;
                }

                return false;
            }
        }
]

if (fs.existsSync(path4)) {
    steps.push(
            {
                path: path4,
                after: function () {
                    // Do not run Step 3 ("match by favoriteArtist") if a favorite song was found
                    if (matchesFavoriteSong) {
                        const nextStep = steps[0];
                        if (nextStep && nextStep.path == path5) { steps.shift() }
                    }
                },
                onCheck: function (favorite) {
                    if (favorite == '') {
                        return false;
                    }
                    if (matcher(songToPost, favorite)) {
                        console.log(songToPost + ' matches a favorite song');
                        matchesFavoriteSong = true;
                        return true;
                    }
                    return false;
                }
            }
    )
}

if (fs.existsSync(path5)) {
    steps.push(
            {
                path: path5,
                onCheck: function (favoriteArtist) {
                    if (favoriteArtist == '') {
                        return false;
                    }
                    const parts = songToPost.split('/')
                    const artist = parts.slice(3,-1)[0]
                    if (matcher(artist, favoriteArtist)) {
                        console.log(songToPost + ' matches fav artist ' + favoriteArtist);
                        matchesFavoriteArtist = true;
                        return true;
                    }
                    return false;
                }
            }
    )
}

runSteps(
    steps,
    function () {
        // all files have been read (or each was stopped early on a match)
        toot(songToPost, matchesFavoriteSong, matchesFavoriteArtist);
    }
);

function matcher(haystack, needle) {
    return haystack == needle || haystack.toLowerCase().includes(needle.toLowerCase())
}

function toot(newSong, isFavoriteSong, isFavoriteArtist) {
    var _visibility = songNumber % post_frequency == 0 ? 'public' : 'unlisted'
    if (DEBUG == "TRUE") {
        _visibility = "direct"
    }
    var favoriteText = "for more cool electronic music go here: ⬇️\n\n"
    if (isFavoriteSong) {
        favoriteText = "This one's a BANGER 🔥 🎚️ 🎛️ 🎧 🔊\n\n"
    }

    var statusParams = {
        status: "this song came from  my feed on SoundCloud: ⬇️\n\n"
        + newSong + "\n\n" + favoriteText
        + "https://soundcloud.com/sour_cream_pringles" +
        "\n\n" + "#EDM #acid #electro #IDM" + "\n\n" +
        "♬♫♪ ヽ(⌐■_■)ﾉ ♪♫♬",
        visibility: _visibility
    }
    
    if (isFavoriteSong || isFavoriteArtist) {
        var accountsArray = ACCOUNTS_TO_TAG.split(',')

        // song matched a favorite artist and not a fav song, only tag the primary account
        if (isFavoriteArtist) { accountsArray = accountsArray.slice(0, 1) }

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
                console.log("songNumber not changed")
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
            console.log("songNumber not changed")
            process.exit(1)
        })
}

function updateSongNum(songNumberString) {
    try {
        fs.writeFileSync(path1, songNumberString);
        console.log('songNumber changed to ' + songNumberString);
    } catch(error) {
        console.log("a WRITE error occurred, errno=" + error.errno + "\n")
        console.log(error)
        process.exit(1)
    }
}
